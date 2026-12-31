"""One due account per authenticated poll. No database transaction spans provider I/O."""
import logging
import os
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime
from uuid import UUID

import psycopg
from fastapi import APIRouter, HTTPException, Request

from tools import delete_account as providers

from .apple_deletion import apple_deletion_setup
from .apple_revocation import revoke
from .database import DATABASE_CA, set_worker_role, validate_database_url, verify_worker_login
from .mail_connections import credential_keys
from .recurring_runtime import require_scheduler

router = APIRouter(prefix="/api/v1/automation/internal")
UNAVAILABLE = "Account deletion worker unavailable"
log = logging.getLogger(__name__)
Ticket = tuple[UUID, UUID]
Snapshot = tuple[bytes | None, list[providers.Mailbox], list[providers.MessageAccount]]


@contextmanager
def transaction(db: providers.Database) -> Iterator[providers.Database]:
    with db.transaction():
        db.execute("set local statement_timeout = '8s'")
        db.execute("set local lock_timeout = '3s'")
        verify_worker_login(db, "vayad_deletion_runner")
        set_worker_role(db, "vayad_deletion_runner")
        yield db


def snapshot(db: providers.Database, ticket: Ticket) -> Snapshot:
    apple = db.execute("select vayad_private.due_apple_grant(%s,%s)", ticket).fetchone()
    if apple is None or not isinstance(apple[0], bytes | None):
        raise ValueError(UNAVAILABLE)
    boxes = db.execute("select * from vayad_private.due_mailboxes(%s,%s) order by id", ticket).fetchall()
    accounts = db.execute("select * from vayad_private.due_message_accounts(%s,%s) order by id", ticket).fetchall()
    return (
        apple[0],
        [providers.Mailbox.model_validate(dict(zip(providers.Mailbox.model_fields, row, strict=True))) for row in boxes],
        [providers.MessageAccount.model_validate(dict(zip(providers.MessageAccount.model_fields, row, strict=True))) for row in accounts],
    )


def process(db: providers.Database) -> bool:
    with transaction(db):
        # A retained database copy stops every erasure in deletion_report.
        # Skip the claim (which also records readiness) even for an empty queue.
        # A blocked poll returns no row. An idle healthy poll returns one NULL.
        row = db.execute(
            """select vayad_private.claim_due_deletion()
               where not exists (select from pg_catalog.pg_namespace n
                                 where pg_catalog.starts_with(n.nspname::text, 'vayad_backup'))"""
        ).fetchone()
        if row is None:
            raise ValueError(UNAVAILABLE)
        if row[0] is None:
            return False
        if not isinstance(row[0], dict):
            raise TypeError(UNAVAILABLE)
        ticket = UUID(row[0]["request_id"]), UUID(row[0]["lease"])
    try:
        with transaction(db):
            original = snapshot(db, ticket)
        grant, boxes, accounts = original
        if grant is not None:
            setup = apple_deletion_setup()
            if setup is None:
                raise ValueError(UNAVAILABLE)
            client, refresh = setup.open(ticket[0], grant)
            revoke(refresh, key=setup.key_for(client), transport=providers.transport, now=datetime.now(UTC))
        connections: list[providers.Mailbox | providers.MessageAccount] = [*boxes, *accounts]
        for item in connections:
            if item.held_elsewhere:
                continue
            # The caller could have lost its lease, or a previously private connection
            # could have become shared, while another provider answered.
            with transaction(db):
                if original != snapshot(db, ticket):
                    raise ValueError(UNAVAILABLE)
            blocked = (providers.withdraw_mailboxes([item]) if isinstance(item, providers.Mailbox)
                       else providers.leave_telegram([item]))
            if blocked:
                raise ValueError(UNAVAILABLE)
        with transaction(db):
            if original != snapshot(db, ticket):
                raise ValueError(UNAVAILABLE)
            result = db.execute("select vayad_private.finish_due_deletion(%s,%s,%s)", (*ticket, grant)).fetchone()
            if result != (True,):
                raise ValueError(UNAVAILABLE)
        return True
    except Exception:
        with transaction(db):
            db.execute("select vayad_private.fail_due_deletion(%s,%s)", ticket)
        raise


def poll() -> bool:
    url = os.getenv("VAYAD_DELETION_DATABASE_URL", "")
    validate_database_url(url, expected_user="vayad_deletion_login")
    # No readiness heartbeat until all provider credentials are configured.
    if apple_deletion_setup() is None or credential_keys() is None:
        raise ValueError(UNAVAILABLE)
    with psycopg.connect(url, sslmode="verify-full", sslrootcert=DATABASE_CA, gssencmode="disable",
                         autocommit=True, connect_timeout=5, prepare_threshold=None,
                         application_name="vayad-deletion") as db:
        return process(db)


@router.get("/account-deletion", include_in_schema=False)
def delete_due_account(request: Request) -> dict[str, bool]:
    require_scheduler(request, UNAVAILABLE)
    # A deployed timer is not permission to erase. No poll means no readiness heartbeat.
    if os.getenv("VAYAD_DELETION_ENABLED") != "1":
        return {"enabled": False, "completed": False}
    try:
        return {"completed": poll()}
    except (ValueError, TypeError, KeyError, RuntimeError, OSError, providers.Stopped, psycopg.Error) as exc:
        log.warning("Account deletion poll failed (%s)", type(exc).__name__)
        raise HTTPException(503, UNAVAILABLE) from None
