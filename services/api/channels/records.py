"""The database for everything that happens without the person: the job, a client's page and what a service reports."""
from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any

import psycopg

from ..database import DATABASE_CA, set_worker_role, verify_worker_login
from .accounts import MessageSetup

Records = psycopg.Connection[tuple[Any, ...]]


@contextmanager
def message_records(setup: MessageSetup) -> Iterator[Records]:
    """One short transaction in a role that can't read any table, only use its own functions."""
    with psycopg.connect(setup.database_url, sslmode="verify-full", sslrootcert=DATABASE_CA, gssencmode="disable",
                         connect_timeout=5, prepare_threshold=None, application_name="vayad-messages") as db:
        db.execute("set local statement_timeout = '8s'")
        db.execute("set local lock_timeout = '3s'")
        verify_worker_login(db, "vayad_message_runner")
        set_worker_role(db, "vayad_message_runner")
        yield db
