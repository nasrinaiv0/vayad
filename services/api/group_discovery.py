"""Admit due invoices into the existing queue in a bounded isolated worker run."""
from datetime import date, datetime
from uuid import UUID

from psycopg import Connection, DatabaseError
from psycopg.types.json import Jsonb

from .collection_enrollment import approved_collection_schedule
from .database import is_idle_autocommit, set_worker_role

DISCOVERY_BATCH = 20


def discover_due_invoices(db: Connection[tuple[object, ...]]) -> dict[str, int]:
    if not is_idle_autocommit(db):
        raise ValueError("Group discovery requires an idle autocommit connection")
    counts = {"enrolled": 0, "review": 0, "jobs": 0}
    for _ in range(DISCOVERY_BATCH):
        with db.transaction():
            db.execute("set local statement_timeout = '8s'")
            db.execute("set local lock_timeout = '3s'")
            db.execute("set local idle_in_transaction_session_timeout = '10s'")
            set_worker_role(db, "vayad_collection_runner")
            # Older workers only understand on-time schedules. Signal support for
            # database-enforced review within this claim transaction, even in a pool.
            db.execute("set local vayad.review_missed = 'on'")
            row = db.execute("select * from vayad_private.claim_group_collection_candidate()").fetchone()
            if row is None:
                break
            workspace, workflow, revision, invoice, definition, digest, approved, issued, due = row
            if (not isinstance(workspace, UUID) or not isinstance(workflow, UUID)
                    or not isinstance(revision, int) or not isinstance(invoice, UUID)
                    or not isinstance(definition, str) or not isinstance(approved, datetime)
                    or approved.utcoffset() is None or type(issued) is not date or type(due) is not date):
                raise DatabaseError("Invalid discovery candidate")
            try:
                schedule = approved_collection_schedule(definition, digest, approved, issued, due)
            except (ValueError, OverflowError):
                schedule = None
            recorded = db.execute(
                "select vayad_private.finish_group_collection_candidate(%s,%s,%s,%s,%s)",
                (workspace, workflow, revision, invoice, None if schedule is None else Jsonb(schedule)),
            ).fetchone()
            if recorded == (0,):
                # Eligibility changed. The next invocation starts with a fresh view.
                break
            if recorded == (-1,):
                counts["review"] += 1
            elif schedule is not None and recorded == (len(schedule),):
                counts["enrolled"] += 1
                counts["jobs"] += len(schedule)
            else:
                raise DatabaseError("Invalid group discovery result")
    return counts
