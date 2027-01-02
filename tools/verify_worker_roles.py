"""Run against disposable PostgreSQL 16+ CI clusters only, using a private socket."""
import os
from pathlib import Path

import psycopg

from services.api.database import verify_worker_login


def check_readiness(db: psycopg.Connection[tuple[object, ...]]) -> None:
    """Exercise the same catalog-only report used before a hosted release."""
    query = (Path(__file__).resolve().parents[1] / "supabase/operations/release-access-check.sql").read_text()

    def statuses() -> dict[str, str]:
        return {str(row[0]): str(row[-1]) for row in db.execute(query)}

    assert statuses() == {key: "missing role" for key in ("recurring", "mailbox", "follow-ups", "deletion", "store")}
    db.execute("create role vayad_mailbox_api nologin")
    assert statuses()["mailbox"] == "missing login"
    db.execute("create role vayad_mailbox_login login noinherit")
    assert statuses()["mailbox"] == "check membership"
    db.execute("grant vayad_mailbox_api to vayad_mailbox_login with admin false, inherit false, set true")
    assert statuses()["mailbox"] == "scoped"
    db.execute("set session authorization vayad_mailbox_login")
    verify_worker_login(db, "vayad_mailbox_api")
    db.execute("reset session authorization")
    db.execute("alter role vayad_mailbox_login createdb")
    assert statuses()["mailbox"] == "check login"
    db.execute("alter role vayad_mailbox_login nocreatedb")
    db.execute("grant vayad_mailbox_api to vayad_mailbox_login with inherit true")
    assert statuses()["mailbox"] == "check membership"
    db.execute("grant vayad_mailbox_api to vayad_mailbox_login with inherit false")
    db.execute("create role unexpected_parent")
    db.execute("grant unexpected_parent to vayad_mailbox_api")
    assert statuses()["mailbox"] == "check role"


def main() -> None:
    socket = Path(os.getenv("PGHOST", "/var/run/postgresql"))
    if not socket.is_absolute():
        raise ValueError("A local socket is required")
    with psycopg.connect(dbname="postgres", host=str(socket)) as db:
        # Uncommitted role and memberships disappear even on assertion failure.
        try:
            check_readiness(db)
            db.execute("create role vayad_collection_runner nologin")
            db.execute("create role vayad_collection_monitor nologin")
            db.execute("create role synthetic_runner login noinherit")
            db.execute("grant vayad_collection_runner to synthetic_runner "
                       "with admin false, inherit false, set true")
            db.execute("set session authorization synthetic_runner")
            verify_worker_login(db, "vayad_collection_runner")
            for statement in (
                "grant vayad_collection_monitor to synthetic_runner",
                ("revoke vayad_collection_monitor from synthetic_runner;"
                 " grant vayad_collection_runner to synthetic_runner with admin true"),
                "grant vayad_collection_runner to synthetic_runner with admin false, inherit true",
                "grant vayad_collection_runner to synthetic_runner with inherit false, set false",
                ("grant vayad_collection_runner to synthetic_runner with set true;"
                 " grant vayad_collection_monitor to vayad_collection_runner"),
            ):
                db.execute("reset session authorization")
                db.execute(statement)
                db.execute("set session authorization synthetic_runner")
                try:
                    verify_worker_login(db, "vayad_collection_runner")
                except ValueError:
                    continue
                raise AssertionError("An unsafe role was accepted")
        finally:
            db.rollback()


if __name__ == "__main__":
    main()
