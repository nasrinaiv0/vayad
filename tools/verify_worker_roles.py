"""Run against disposable PostgreSQL 16+ CI clusters only, using a private socket."""
import os
from pathlib import Path

import psycopg

from services.api.database import verify_worker_login


def main() -> None:
    socket = Path(os.getenv("PGHOST", "/var/run/postgresql"))
    if not socket.is_absolute():
        raise ValueError("A local socket is required")
    with psycopg.connect(dbname="postgres", host=str(socket)) as db:
        # Uncommitted role and memberships disappear even on assertion failure.
        try:
            db.execute("create role vayad_collection_runner nologin")
            db.execute("create role vayad_collection_monitor nologin")
            db.execute("create role synthetic_runner login noinherit")
            db.execute("grant vayad_collection_runner to synthetic_runner "
                       "with admin false, inherit false, set true")
            db.execute("set session authorization synthetic_runner")
            verify_worker_login(db, "vayad_collection_runner")
            for statement in (
                "grant vayad_collection_monitor to synthetic_runner",
                "revoke vayad_collection_monitor from synthetic_runner;"
                " grant vayad_collection_runner to synthetic_runner with admin true",
                "grant vayad_collection_runner to synthetic_runner with admin false, inherit true",
                "grant vayad_collection_runner to synthetic_runner with inherit false, set false",
                "grant vayad_collection_runner to synthetic_runner with set true;"
                " grant vayad_collection_monitor to vayad_collection_runner",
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
