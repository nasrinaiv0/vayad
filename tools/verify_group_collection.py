"""Exercise durable approval, concurrent discovery and controls on the disposable CI fixture."""
from argparse import ArgumentParser
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from threading import Barrier
from unittest.mock import patch
from uuid import UUID

import psycopg
from fastapi import HTTPException
from psycopg.errors import InsufficientPrivilege, UniqueViolation
from psycopg.types.json import Jsonb

from services.api import group_workflow
from services.api.automation import group_collection_rule
from services.api.collection_worker import run_batch
from services.api.group_discovery import discover_due_invoices

WORKSPACE = UUID("98700000-0000-4000-8000-000000000001")
OWNER = UUID("91000000-0000-4000-8000-000000000001")
SESSION = UUID("92000000-0000-4000-8000-000000000001")
ACTOR = WORKSPACE, OWNER, SESSION, "aal1"
WORKFLOW = UUID("98700000-0000-4000-8000-000000000015")
CONNECTION = UUID("98700000-0000-4000-8000-000000000002")
REAL_CONNECTION = UUID("98700000-0000-4000-8000-000000000003")
FOLDERS = [UUID(f"98700000-0000-4000-8000-00000000000{i}") for i in (5, 6)]
GROUPS = [UUID(f"98700000-0000-4000-8000-00000000000{i}") for i in (7, 8)]
SAVE = "select vayad_private.save_group_collection(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)"
CONTROL = "select vayad_private.control_group_collection(%s,%s,%s,%s,%s,%s,%s,%s,%s)"
READ = "select vayad_private.read_group_collection(%s,%s,%s,%s,%s,null,1)"
DATABASE = "vayad_snapshot_rehearsal"


def verify_stale_approval(db: psycopg.Connection) -> None:
    """Use real database savepoints to test rejecting a command reviewed against v2."""
    @contextmanager
    def same_session() -> Iterator[psycopg.Connection]:
        with db.transaction():
            yield db

    # Keep this interleaving local to the fixture. Discovery still starts from
    # saved v3 with approved v2 after the outer transaction has rolled back.
    with db.transaction(force_rollback=True), patch.object(group_workflow, "group_database", same_session):
        initial = group_workflow.get_group_approval(WORKFLOW, ACTOR)
        assert (initial.status, initial.revision, initial.approval.revision) == ("active", 3, 2)
        assert initial.approval.rule.name == "Group Invoice Collection"
        row = db.execute(CONTROL, (*ACTOR, WORKFLOW, 3, "active", UUID(int=911), "activate")).fetchone()
        assert row is not None and row[0]["active_revision"] == 3
        updated = group_workflow.get_group_approval(WORKFLOW, ACTOR)
        assert updated.approval.revision == 3 and updated.approval.rule.name == "Group collection revision two"
        stale = group_workflow.GroupCommand(command_id=UUID(int=912), expected_revision=3,
                                            expected_active_revision=2, expected_status="active", action="stop")
        try:
            group_workflow.control_group_workflow(WORKFLOW, stale, ACTOR)
        except HTTPException as error:
            assert error.status_code == 409
        else:
            raise AssertionError("An old approval allowed a newer revision to be stopped")
        state = db.execute(READ, (*ACTOR, WORKFLOW)).fetchone()
        assert state is not None and state[0]["status"] == "active" and state[0]["active_revision"] == 3
        fresh = stale.model_copy(update={"expected_active_revision": 3})
        stopped = group_workflow.control_group_workflow(WORKFLOW, fresh, ACTOR)
        assert (stopped.status, stopped.active_revision) == ("stopped", 3)
        assert group_workflow.control_group_workflow(WORKFLOW, fresh, ACTOR) == stopped
        assert group_workflow.get_group_approval(WORKFLOW, ACTOR) == updated.model_copy(update={"status": "stopped"})
    print("Stale approval rolled back. Current approval and replay passed.")


def verify_approval() -> None:
    original = group_collection_rule("UTC")
    revised = original.model_copy(update={"name": "Group collection revision two"})
    payload = Jsonb(original.model_dump(mode="json", by_alias=True))
    with psycopg.connect(dbname=DATABASE, autocommit=True) as db:
        db.execute("set role vayad_group_collection_api")
        args = (*ACTOR, WORKFLOW, 0, payload, original.digest(),
                REAL_CONNECTION, False, FOLDERS, False, [], GROUPS)
        try:
            db.execute(SAVE, (*args[:10], [UUID("98800000-0000-4000-8000-000000000005")], *args[11:]))
        except InsufficientPrivilege:
            pass
        else:
            raise AssertionError("A foreign workspace folder was accepted")
        assert db.execute(SAVE, args).fetchone() == (1,)
        assert db.execute(SAVE, args).fetchone() == (1,)
        try:
            db.execute(CONTROL, (*ACTOR, WORKFLOW, 1, "draft", UUID(int=1), "activate"))
        except InsufficientPrivilege:
            pass
        else:
            raise AssertionError("A real provider connection could activate")
        assert db.execute(SAVE, (*args[:5], 1, *args[6:8], CONNECTION, *args[9:])).fetchone() == (2,)
        activation = (*ACTOR, WORKFLOW, 2, "draft", UUID(int=2), "activate")
        approved = db.execute(CONTROL, activation).fetchone()
        assert approved is not None and approved[0]["active_revision"] == 2
        assert db.execute(CONTROL, activation).fetchone() == approved
        try:
            db.execute(CONTROL, (*activation[:-1], "pause"))
        except UniqueViolation:
            pass
        else:
            raise AssertionError("A command ID was rebound")
        assert db.execute(
            SAVE, (*args[:5], 2, Jsonb(revised.model_dump(mode="json", by_alias=True)),
                   revised.digest(), CONNECTION, *args[9:]),
        ).fetchone() == (3,)
        row = db.execute(READ, (*ACTOR, WORKFLOW)).fetchone()
        assert row is not None and (row[0]["revision"], row[0]["active_revision"]) == (3, 2)
        verify_stale_approval(db)
        invalid = WORKSPACE, UUID("91000000-0000-4000-8000-000000000002"), SESSION, "aal1"
        try:
            db.execute(READ, (*invalid, WORKFLOW))
        except InsufficientPrivilege:
            pass
        else:
            raise AssertionError("An unbound workspace manager session read a workflow")


def verify_discovery(expected_holds: int) -> None:
    start = Barrier(2)

    def worker() -> dict[str, int]:
        with psycopg.connect(dbname=DATABASE, autocommit=True) as conn:
            start.wait(timeout=10)
            return discover_due_invoices(conn)

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = [pool.submit(worker), pool.submit(worker)]
        outcomes = [item.result(timeout=25) for item in results]
    assert sum(r["review"] for r in outcomes) == expected_holds, outcomes
    assert sum(r["jobs"] for r in outcomes) == 4
    assert sum(r["enrolled"] for r in outcomes) == 1

    with psycopg.connect(dbname=DATABASE, autocommit=True) as db:
        assert discover_due_invoices(db) == {"jobs": 0, "enrolled": 0, "review": 0}
    print("Durable draft, approval, two workers and restart replay passed.")


def verify_controls(expected_holds: int) -> None:
    with psycopg.connect(dbname=DATABASE, autocommit=True) as db:
        outcomes = run_batch(db)
        assert outcomes == {"failed": 1}, outcomes
        db.execute("set role vayad_group_collection_api")
        overview = db.execute("select vayad_private.read_group_collection_overview(%s,%s,%s,%s)", ACTOR).fetchone()
        assert overview is not None and overview[0]["active_workflows"] == 1
        assert overview[0]["awaiting_payment"] == 1 and overview[0]["failed_jobs"] == 0
        assert overview[0]["review_required_jobs"] == 1 and overview[0]["discovery_holds"] == expected_holds
        for command, action, prior, expected in (
            (3, "pause", "active", "paused"), (4, "resume", "paused", "active"),
            (5, "stop", "active", "stopped"),
        ):
            row = db.execute(CONTROL, (*ACTOR, WORKFLOW, 3, prior, UUID(int=command), action)).fetchone()
            assert row is not None and row[0]["status"] == expected
    print("Changed folder scope held the due job for review. Lifecycle controls passed.")


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--controls", action="store_true")
    parser.add_argument("--prepare-only", action="store_true")
    parser.add_argument("--discovery-only", action="store_true")
    parser.add_argument("--missed-review", action="store_true")
    args = parser.parse_args()
    if args.controls:
        verify_controls(int(args.missed_review))
    else:
        if not args.discovery_only:
            verify_approval()
        if not args.prepare_only:
            verify_discovery(int(args.missed_review))
