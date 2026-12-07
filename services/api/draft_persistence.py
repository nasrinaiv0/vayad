"""Server-only persistence of complete personal drafts; never issues invoices."""
from __future__ import annotations

from uuid import UUID

from psycopg import Connection, DatabaseError

from .draft_snapshots import DraftContent, DraftSnapshot, create_snapshot, encode_snapshot
from .templates import VerifiedPrincipal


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
    snapshot = create_snapshot(content)
    canonical, _ = encode_snapshot(snapshot)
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
) -> DraftSnapshot | None:
    """Return only the verified owner's complete snapshot, never a synthetic legacy record."""
    actor = _actor(principal)
    with db.transaction():
        db.execute("set local lock_timeout = '3s'")
        row = db.execute(
            "select vayad_private.read_complete_draft(%s, %s, %s, %s)::text",
            (*actor, draft_id),
        ).fetchone()
    if row is None:
        raise DatabaseError("Complete draft read failed")
    if row[0] is None:
        return None
    if not isinstance(row[0], str):
        raise DatabaseError("Invalid stored snapshot")
    snapshot = DraftSnapshot.model_validate_json(row[0])
    # PostgreSQL jsonb does not preserve canonical text ordering; re-encode
    # the validated model and enforce the original canonical size limit.
    encode_snapshot(snapshot)
    return snapshot
