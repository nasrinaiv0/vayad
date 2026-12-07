"""Server-only persistence of complete personal drafts; never issues invoices."""
from __future__ import annotations

import re
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Literal
from uuid import UUID

import psycopg
from psycopg import Connection, DatabaseError
from psycopg.conninfo import conninfo_to_dict

from .auth import VerifiedPrincipal
from .domain import StrictModel
from .draft_snapshots import DraftContent, DraftSnapshot, create_snapshot, encode_snapshot


class CompleteDraft(StrictModel):
    status: Literal["complete"] = "complete"
    snapshot: DraftSnapshot
    next_draft_id: UUID | None = None


class LegacyDraft(StrictModel):
    status: Literal["legacy"] = "legacy"


class DraftInputError(ValueError):
    """The requested content violates the snapshot contract."""


def validate_draft_database_url(database_url: str) -> None:
    try:
        params = conninfo_to_dict(database_url)
    except psycopg.ProgrammingError:
        raise ValueError("Dedicated draft database URI required") from None
    host = params.get("host")
    if (
        not database_url.startswith(("postgresql://", "postgres://"))
        or not isinstance(host, str)
        or not re.fullmatch(r"[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*", host)
        or params.get("user") != "vayad_draft_login"
        or not params.get("dbname")
        or params.keys() - {"host", "port", "user", "password", "dbname", "sslmode"}
    ):
        raise ValueError("Dedicated draft database URI required")


@contextmanager
def draft_database(database_url: str) -> Iterator[Connection[tuple[object, ...]]]:
    validate_draft_database_url(database_url)
    with psycopg.connect(database_url, sslmode="verify-full", sslrootcert="system",
                         gssencmode="disable", connect_timeout=5, prepare_threshold=None,
                         application_name="vayad-draft-api") as db:
        db.execute("set transaction isolation level read committed")
        db.execute("set local statement_timeout = '8s'")
        db.execute("set local role vayad_draft_api")
        yield db


def _actor(principal: VerifiedPrincipal) -> tuple[UUID, UUID, str]:
    # Only the existing verified JWT adapter may construct this principal.
    if (principal.workspace != f"personal:{principal.subject}" or principal.role != "owner"
            or principal.session_id is None or principal.assurance is None
            or principal.assurance not in ("aal1", "aal2")):
        raise PermissionError("Verified personal account required")
    return UUID(principal.subject), UUID(principal.session_id), principal.assurance


def save_personal_draft(
    db: Connection[tuple[object, ...]], *, principal: VerifiedPrincipal,
    draft_id: UUID, content: DraftContent,
) -> DraftSnapshot:
    """Atomically write a complete draft, or replay the exact immutable snapshot."""
    actor = _actor(principal)
    if content.previous_draft_id == draft_id:
        raise DraftInputError("A revision needs a new identifier")
    try:
        snapshot = create_snapshot(content)
        canonical, _ = encode_snapshot(snapshot)
    except ValueError as exc:
        raise DraftInputError("Invalid complete draft content") from exc
    with db.transaction():
        db.execute("set local lock_timeout = '3s'")
        result = db.execute(
            "select vayad_private.persist_complete_draft(%s, %s, %s, %s, %s::jsonb)",
            (*actor, draft_id, canonical),
        ).fetchone()
        if result != (draft_id,):
            raise DatabaseError("Complete draft persistence failed")
    return snapshot


def read_personal_draft(
    db: Connection[tuple[object, ...]], *, principal: VerifiedPrincipal, draft_id: UUID,
) -> CompleteDraft | LegacyDraft | None:
    """Distinguish an owned legacy record from a missing or foreign record."""
    actor = _actor(principal)
    with db.transaction():
        db.execute("set local lock_timeout = '3s'")
        row = db.execute(
            "select snapshot::text, next_draft_id "
            "from vayad_private.read_complete_draft(%s, %s, %s, %s)",
            (*actor, draft_id),
        ).fetchone()
    if row is None:
        return None
    if row[0] is None:
        return LegacyDraft()
    if not isinstance(row[0], str):
        raise DatabaseError("Invalid stored snapshot")
    snapshot = DraftSnapshot.model_validate_json(row[0])
    # PostgreSQL jsonb does not preserve canonical text ordering; re-encode
    # the validated model and enforce the original canonical size limit.
    encode_snapshot(snapshot)
    next_draft_id = row[1]
    if next_draft_id is not None and not isinstance(next_draft_id, UUID):
        raise DatabaseError("Invalid stored draft successor")
    return CompleteDraft(snapshot=snapshot, next_draft_id=next_draft_id)
