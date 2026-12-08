"""Server-only persistence of complete personal drafts; never issues invoices."""
from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from typing import Literal
from uuid import UUID

import psycopg
from psycopg import Connection, DatabaseError
from pydantic import TypeAdapter

from .auth import VerifiedPrincipal
from .database import validate_database_url
from .domain import StrictModel
from .draft_snapshots import DraftContent, DraftSnapshot, create_snapshot, encode_snapshot
from .personal_export import EXPORT_PAGE_SIZE, ExportRecord, ExportSection, PersonalRecordsPage

export_record = TypeAdapter(ExportRecord)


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
        validate_database_url(database_url, expected_user="vayad_draft_login")
    except ValueError:
        raise ValueError("Dedicated draft database URI required") from None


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


def delete_personal_draft(
    db: Connection[tuple[object, ...]], *, principal: VerifiedPrincipal, draft_id: UUID,
) -> Literal["deleted", "missing", "stale"]:
    actor = _actor(principal)
    db.execute("set local lock_timeout = '3s'")
    row = db.execute(
        "select vayad_private.delete_complete_draft(%s, %s, %s, %s)", (*actor, draft_id),
    ).fetchone()
    if row == ("deleted",):
        return "deleted"
    if row == ("missing",):
        return "missing"
    if row == ("stale",):
        return "stale"
    raise DatabaseError("Invalid draft deletion result")


def export_personal_page(
    db: Connection[tuple[object, ...]], *, principal: VerifiedPrincipal, section: ExportSection,
    after: UUID | None,
) -> PersonalRecordsPage:
    actor = _actor(principal)
    rows = db.execute(
        "select record_id, payload::text from vayad_private.export_personal_page(%s, %s, %s, %s, %s) "
        "order by record_id",
        (*actor, section, after),
    ).fetchall()
    if len(rows) > EXPORT_PAGE_SIZE + 1:
        raise DatabaseError("Invalid personal records page size")
    records: list[ExportRecord] = []
    for record_id, payload in rows[:EXPORT_PAGE_SIZE]:
        if not isinstance(record_id, UUID) or not isinstance(payload, str):
            raise DatabaseError("Invalid personal export record")
        record = export_record.validate_json(payload)
        if record.section != section:
            raise DatabaseError("Invalid personal records section")
        records.append(record)
    next_after = rows[EXPORT_PAGE_SIZE - 1][0] if len(rows) > EXPORT_PAGE_SIZE else None
    if next_after is not None and not isinstance(next_after, UUID):
        raise DatabaseError("Invalid personal records cursor")
    return PersonalRecordsPage(section=section, records=records, next_after=next_after)
