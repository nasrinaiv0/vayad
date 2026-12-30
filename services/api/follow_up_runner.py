"""The scheduled job for follow-ups: read the client's new emails, decide, then send at most one reminder.

The database picks who is due and claims each reminder before it goes out, so two runs can't send it twice and Pause
always wins. No connection to the database is open while a mail provider answers. Nothing a client wrote is logged.
"""
import logging
import time
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from datetime import date, datetime
from decimal import Decimal
from hashlib import sha256
from typing import Any, Literal, NamedTuple
from uuid import UUID

import psycopg
from fastapi import APIRouter, HTTPException, Request
from pydantic import TypeAdapter

from .client_mail import ReadFailed, ReadRefused, read_client
from .client_reply import Outcome, decide
from .database import DATABASE_CA, set_worker_role, verify_worker_login
from .domain import StrictModel
from .draft_snapshots import DraftSnapshot
from .follow_up_email import compose_reminder
from .follow_ups import VERSION, FollowUpSetup, choice_token, follow_up_setup
from .invoice_summary import Owed, Summary, summarize
from .invoicing import money
from .mail import MailCredentialUnavailable
from .mail_tokens import can_read
from .mailbox_send import OutgoingMail, Result, dispatch, usable
from .mailbox_vault import Access, MailboxBinding, MailboxProvider, OAuthAccess, seal, unseal
from .recurring_runtime import require_scheduler

router = APIRouter(prefix="/api/v1/automation/internal")
log = logging.getLogger("vayad.follow_ups")

THREADS = 4
RUN_BUDGET_S = 8.0  # no new follow-up is started after this. One that has started can take about 45 seconds.
UNAVAILABLE = "Follow-up runner is unavailable"
RECORDED = {Result.ACCEPTED: "sent", Result.UNKNOWN: "unknown", Result.REFUSED: "refused", Result.TOO_LARGE: "refused",
            Result.BAD_RECIPIENT: "bad_recipient", Result.UNAVAILABLE: "later", Result.RECONNECT: "reconnect"}


class Due(NamedTuple):
    """One row of take_follow_up, in its order."""
    id: UUID
    lease: UUID
    owner_id: UUID
    mailbox_id: UUID
    provider: MailboxProvider
    mailbox_address: str
    credential: bytes
    client_address: str
    business: str
    label: str
    amount: str
    subject: str
    message_id: str
    due_date: date
    wording: dict[str, str]
    kind: str
    send_on: date
    read_from: datetime


class SavedInvoice(StrictModel):
    """What read_follow_up_invoice returns."""
    snapshot: DraftSnapshot
    paid: str
    balance: str


class Settled(StrictModel):
    """The person recorded the whole total as paid."""
    settled: Literal["paid"]


_found: TypeAdapter[SavedInvoice | Settled] = TypeAdapter(SavedInvoice | Settled)


class RunResult(StrictModel):
    handled: int
    sent: int


@contextmanager
def runner_database(setup: FollowUpSetup) -> Iterator[psycopg.Connection[tuple[Any, ...]]]:
    """One short transaction as the job's own role, which can't read any table."""
    with psycopg.connect(setup.database_url, sslmode="verify-full", sslrootcert=DATABASE_CA, gssencmode="disable",
                         connect_timeout=5, prepare_threshold=None, application_name="vayad-follow-ups") as db:
        db.execute("set transaction isolation level read committed")
        db.execute("set local statement_timeout = '8s'")
        db.execute("set local lock_timeout = '3s'")
        verify_worker_login(db, "vayad_follow_up_runner")
        set_worker_role(db, "vayad_follow_up_runner")
        yield db


def _take(setup: FollowUpSetup) -> Due | None:
    with runner_database(setup) as db:
        row = db.execute("select * from vayad_private.take_follow_up(%s,%s)", (VERSION, list(setup.providers))).fetchone()
    return None if row is None else Due(*row)


def _claimed(setup: FollowUpSetup, due: Due, outcome: str, invoice: SavedInvoice | None = None) -> bool:
    """Records what the check found. True only when the reminder may go out now."""
    with runner_database(setup) as db:
        if outcome == "send":
            # Share the account lock with record_payment and persist_complete_draft.
            # Read in a separate statement so a payment that committed while we
            # waited is visible. The lock ends at claim commit, before provider I/O.
            db.execute("select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(%s::text, 670124))",
                       (due.owner_id,))
            current = _invoice(db, due)
            if isinstance(current, Settled):
                outcome = "paid"
            elif invoice is None or current != invoice:
                outcome = "check_failed"
        row = db.execute("select vayad_private.decide_follow_up(%s,%s,%s,%s,%s,%s)",
                         (due.id, due.lease, due.send_on, outcome, VERSION, list(setup.providers))).fetchone()
    return row == (True,)


def _finish(setup: FollowUpSetup, due: Due, result: str) -> None:
    with runner_database(setup) as db:
        db.execute("select vayad_private.finish_follow_up(%s,%s,%s)", (due.id, due.lease, result))


def _access(setup: FollowUpSetup, due: Due) -> Access:
    box = MailboxBinding(due.owner_id, due.mailbox_id, due.provider, due.mailbox_address)

    def keep(renewed: Access) -> bool:
        with runner_database(setup) as db:
            row = db.execute("select vayad_private.renew_follow_up_mailbox(%s,%s,%s,%s)",
                       (due.id, due.lease, due.credential, seal(setup.mailboxes.keys, box, renewed))).fetchone()
            return row == (True,)

    try:
        access = usable(setup.mailboxes, box, unseal(setup.mailboxes.keys, box, due.credential), keep)
    except MailCredentialUnavailable:
        raise ReadRefused("sealed") from None
    if access is Result.RECONNECT:
        raise ReadRefused("renewal")
    if isinstance(access, Result):
        raise ReadFailed("renewal")
    if isinstance(access, OAuthAccess) and not can_read(access.scopes):
        raise ReadRefused("scope")
    return access


def _invoice(db: psycopg.Connection[tuple[Any, ...]], due: Due) -> SavedInvoice | Settled:
    row = db.execute("select vayad_private.read_follow_up_invoice(%s,%s)::text", (due.id, due.lease)).fetchone()
    if row is None or row[0] is None:
        raise ValueError("No current invoice")
    saved = _found.validate_json(row[0])
    if isinstance(saved, SavedInvoice):
        paid, balance = Decimal(saved.paid), Decimal(saved.balance)
        currency = saved.snapshot.content.invoice.currency
        if (not paid.is_finite() or not balance.is_finite() or paid < 0 or balance <= 0
                or paid != money(paid, currency) or balance != money(balance, currency)
                or paid + balance != Decimal(saved.snapshot.totals.total)):
            raise ValueError("Inconsistent balance")
    return saved


def _reminder(setup: FollowUpSetup, due: Due, summary: Summary) -> OutgoingMail:
    link = f"{setup.origin}/#pay-date/{choice_token(setup.mailboxes.state_key, due.id)}"
    return compose_reminder(business=due.business, address=due.mailbox_address, to=due.client_address, subject=due.subject,
                            message_id=due.message_id, label=due.label, amount=due.amount, due_date=due.due_date,
                            words=due.wording[due.kind], link=link, summary=summary)


def _check(setup: FollowUpSetup, due: Due) -> tuple[Access, Outcome]:
    access = _access(setup, due)
    reading = read_client(due.provider, access, due.client_address, due.read_from)
    if not reading.complete:
        return access, "unclear"
    return access, decide(reading.emails, label=due.label, message_id=due.message_id, sender=due.mailbox_address)


def _handle(setup: FollowUpSetup, due: Due) -> bool:
    try:
        with runner_database(setup) as db:
            invoice = _invoice(db, due)
        if isinstance(invoice, Settled):
            return _claimed(setup, due, invoice.settled)
        summary = summarize(invoice.snapshot, Owed(Decimal(invoice.paid), Decimal(invoice.balance)),
                            pdf="the PDF of the invoice in the first email")
        mail = _reminder(setup, due, summary)
        access, outcome = _check(setup, due)
        if not _claimed(setup, due, outcome, invoice):
            return False
    except ReadRefused:
        return _claimed(setup, due, "refused")
    except Exception as error:  # noqa: BLE001 - without a finished check, nothing is sent
        log.warning("follow-up check did not finish (%s)", type(error).__name__)
        return _claimed(setup, due, "check_failed")
    digest = sha256(b"follow-up:" + due.id.bytes + due.send_on.isoformat().encode()).digest()
    try:
        result = RECORDED[dispatch(due.provider, access, mail, digest)]
    except Exception as error:  # noqa: BLE001 - it may have gone out, so it is never tried again
        log.warning("follow-up result unknown (%s)", type(error).__name__)
        result = "unknown"
    _finish(setup, due, result)
    return result == "sent"


def _work(setup: FollowUpSetup, until: float) -> tuple[int, int, bool]:
    handled = sent = 0
    try:
        while time.monotonic() < until and (due := _take(setup)) is not None:
            handled += 1
            sent += _handle(setup, due)
    except (psycopg.Error, OSError, ValueError) as error:
        log.warning("follow-up storage failed (%s)", type(error).__name__)
        return handled, sent, False
    return handled, sent, True


@router.get("/follow-ups", include_in_schema=False)
def run_follow_ups(request: Request) -> RunResult:
    setup = follow_up_setup()
    if setup is None:
        raise HTTPException(503, UNAVAILABLE)
    require_scheduler(request, UNAVAILABLE)
    until = time.monotonic() + RUN_BUDGET_S
    with ThreadPoolExecutor(THREADS) as pool:
        done = list(pool.map(lambda _: _work(setup, until), range(THREADS)))
    handled, sent = sum(count for count, _, _ in done), sum(count for _, count, _ in done)
    if handled == 0 and not any(fine for _, _, fine in done):
        raise HTTPException(503, UNAVAILABLE)
    log.info("follow-ups handled %d, sent %d", handled, sent)
    return RunResult(handled=handled, sent=sent)
