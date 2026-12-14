"""Gated approval and durable enrollment in the existing collection job queue."""
import json
import re
from datetime import date, datetime
from uuid import UUID

from psycopg import Connection, DatabaseError

from .auth import VerifiedPrincipal
from .automation import RuleDefinition, schedule

RULE_ID = re.compile(r"rv_[0-9a-f]{24}")


def _actor(principal: VerifiedPrincipal, workspace_id: UUID) -> tuple[UUID, UUID, UUID, str]:
    if (principal.workspace != str(workspace_id) or principal.role not in ("owner", "admin")
            or principal.session_id is None or principal.assurance not in ("aal1", "aal2")):
        raise PermissionError("Verified workspace manager required")
    return workspace_id, UUID(principal.subject), UUID(principal.session_id), principal.assurance


def approve_collection_rule(
    db: Connection[tuple[object, ...]], *, principal: VerifiedPrincipal,
    workspace_id: UUID, definition: RuleDefinition,
) -> str:
    actor = _actor(principal, workspace_id)
    with db.transaction():
        db.execute("set local lock_timeout = '3s'")
        row = db.execute(
            "select vayad_private.approve_collection_rule(%s,%s,%s,%s,%s::jsonb,%s)",
            (*actor, definition.model_dump_json(by_alias=True), definition.digest()),
        ).fetchone()
        if row is None or not isinstance(row[0], str) or not RULE_ID.fullmatch(row[0]):
            raise DatabaseError("Collection rule approval is unavailable")
        return row[0]


def enroll_collection(
    db: Connection[tuple[object, ...]], *, principal: VerifiedPrincipal, workspace_id: UUID,
    invoice_id: UUID, rule_id: str, connection_id: UUID, assignment_id: UUID,
) -> int:
    actor = _actor(principal, workspace_id)
    if not RULE_ID.fullmatch(rule_id):
        raise ValueError("Invalid approved collection version")
    args = (*actor, invoice_id, rule_id, connection_id)
    with db.transaction():
        db.execute("set local lock_timeout = '3s'")
        db.execute("set local statement_timeout = '8s'")
        row = db.execute(
            "select definition::text,digest,approved_at,issue_date,due_date "
            "from vayad_private.lock_collection_enrollment(%s,%s,%s,%s,%s,%s,%s)",
            args,
        ).fetchone()
        if row is None:
            raise PermissionError("Collection enrollment unavailable")
        definition, digest, approved_at, issue_date, due_date = row
        if (not isinstance(definition, str) or not isinstance(approved_at, datetime)
                or approved_at.utcoffset() is None or type(issue_date) is not date or type(due_date) is not date):
            raise DatabaseError("Invalid enrollment scope")
        try:
            jobs = approved_collection_schedule(definition, digest, approved_at, issue_date, due_date)
        except ValueError as error:
            raise DatabaseError(str(error)) from error
        written = db.execute(
            "select vayad_private.record_collection_enrollment(%s,%s,%s,%s,%s,%s,%s,%s,%s::jsonb)",
            (*args, assignment_id, json.dumps(jobs)),
        ).fetchone()
        if written != (len(jobs),):
            raise DatabaseError("Collection enrollment did not record the approved schedule")
    return len(jobs)

def approved_collection_schedule(
    definition: str, digest: object, approved_at: datetime, issue_date: date, due_date: date,
) -> list[dict[str, str | int]]:
    rule = RuleDefinition.model_validate_json(definition)
    if rule.digest() != digest:
        raise ValueError("Approved collection version does not match the stored digest")
    occurrences = schedule(rule, issue_date=issue_date, due_date=due_date, approved_at=approved_at)
    return [{"step_index": item.step_index, "run_at": item.utc, "local_intent": item.local}
            for item in occurrences]
