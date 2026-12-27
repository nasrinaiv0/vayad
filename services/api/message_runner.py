"""The scheduled job for automatic reminders in apps and by SMS: it asks for one due message at a time and sends it once.

The database decides, right before each message, whether it may go out: agreed, not stopped, still owed, daytime where the
client is, not too many. It claims the message in the same step, so two runs can't send it twice. No connection to the
database is open while a service answers. When it is unclear whether a message went out, it is never sent again.
"""
from __future__ import annotations

import logging
import time
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
from typing import NamedTuple
from uuid import UUID

import psycopg
from fastapi import APIRouter, HTTPException, Request

from .channels import (
    Provider,
    Way,
    line,
    providers_on,
    semaphore,
    telegram,
    twilio,
    whatsapp,
    wire,
)
from .channels.accounts import Access, Binding, MessageSetup, message_setup, unseal
from .channels.records import message_records
from .channels.wire import Sent
from .channels.words import WORDING, Facts, problem, template_values, text_for
from .domain import StrictModel
from .mail import MailCredentialUnavailable
from .recurring_runtime import require_scheduler

router = APIRouter(prefix="/api/v1/automation/internal")
log = logging.getLogger("vayad.messages")

THREADS = 4
RUN_BUDGET_S = 8.0  # no new message is started after this. One that has started is over in about 20 seconds.
UNAVAILABLE = "Message runner is unavailable"


class Due(NamedTuple):
    """One row of take_message, in its order."""

    plan_id: UUID
    lease: UUID
    position: int
    account_id: UUID
    owner_id: UUID
    provider: Provider
    credential: bytes


class Claimed(StrictModel):
    """A message that may go out now, and only now."""

    send_id: UUID
    to: str
    channel: Way
    words: str
    balance: Decimal
    facts: Facts


class RunResult(StrictModel):
    handled: int
    sent: int


def _take(setup: MessageSetup) -> Due | None:
    with message_records(setup) as db:
        row = db.execute("select * from vayad_private.take_message(%s, %s)", (list(setup.on), WORDING)).fetchone()
    return None if row is None else Due(*row)


def _release(setup: MessageSetup, due: Due) -> None:
    with message_records(setup) as db:
        db.execute("select vayad_private.release_message(%s, %s, %s)", (due.plan_id, due.lease, due.account_id))


def _decide(setup: MessageSetup, due: Due) -> Claimed | None:
    with message_records(setup) as db:
        row = db.execute("select vayad_private.decide_message(%s, %s, %s, %s, %s)",
                         (due.plan_id, due.lease, due.position, list(setup.on), WORDING)).fetchone()
    return None if row is None or row[0] is None else Claimed.model_validate(row[0], strict=False)


def _finish(setup: MessageSetup, claimed: Claimed, sent: Sent) -> None:
    with message_records(setup) as db:
        db.execute("select vayad_private.finish_message(%s, %s, %s, %s, %s)", (claimed.send_id, sent.result, sent.reference or None, sent.reason, sent.known_as))


def _send(access: Access, message: Claimed) -> Sent:
    if problem(access.provider, message.words, message.facts) is not None:
        return Sent("refused", reason="text")
    text = text_for(access.provider, message.words, message.facts, message.balance)
    match access:
        case telegram.TelegramAccess():
            return telegram.send(wire.https, access, message.to, text)
        case whatsapp.WhatsAppAccess():
            return whatsapp.send(wire.https, access, message.to, template_values(message.facts, message.balance))
        case line.LineAccess():
            return line.send(wire.https, access, message.to, text, str(message.send_id))
        case semaphore.SemaphoreAccess():
            return semaphore.send(wire.https, access, message.to, text)
        case twilio.TwilioAccess():
            return twilio.send(wire.https, access, message.to, text)


def _handle(setup: MessageSetup, due: Due) -> bool:
    try:
        access = unseal(setup.keys, Binding(due.owner_id, due.account_id, due.provider), bytes(due.credential))
    except MailCredentialUnavailable:
        log.warning("message access could not be opened")
        _release(setup, due)
        return False
    claimed = _decide(setup, due)
    if claimed is None:  # paid, stopped, changed or handled by another run since it was taken
        return False
    try:
        sent = _send(access, claimed)
    except Exception as error:  # noqa: BLE001 - it may have gone out, so it is never tried again
        log.warning("message result unknown (%s)", type(error).__name__)
        sent = Sent("unknown")
    _finish(setup, claimed, sent)
    return sent.result == "accepted"


def _work(setup: MessageSetup, until: float) -> tuple[int, int, bool]:
    handled = sent = 0
    try:
        while time.monotonic() < until and (due := _take(setup)) is not None:
            handled += 1
            sent += _handle(setup, due)
    except (psycopg.Error, OSError, ValueError) as error:
        log.warning("message storage failed (%s)", type(error).__name__)
        return handled, sent, False
    return handled, sent, True


@router.get("/messages", include_in_schema=False)
def run_messages(request: Request) -> RunResult:
    require_scheduler(request, UNAVAILABLE)
    if not providers_on():
        return RunResult(handled=0, sent=0)  # switched off on purpose, which is no failure
    setup = message_setup()
    if setup is None:
        raise HTTPException(503, UNAVAILABLE)
    until = time.monotonic() + RUN_BUDGET_S
    with ThreadPoolExecutor(THREADS) as pool:
        done = list(pool.map(lambda _: _work(setup, until), range(THREADS)))
    handled, sent = sum(count for count, _, _ in done), sum(count for _, count, _ in done)
    if handled == 0 and not any(fine for _, _, fine in done):
        raise HTTPException(503, UNAVAILABLE)
    log.info("messages handled %d, accepted %d", handled, sent)
    return RunResult(handled=handled, sent=sent)
