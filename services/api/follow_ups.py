"""Start and steer automatic follow-ups for an email that went out from the person's own mailbox.

A person accepts one page before Vayad may look for a client's emails, and approves every date and text of a plan.
Nothing is sent here: follow_up_runner.py does that, on a schedule. Off until every setting is present.
"""
import base64
import hmac
import os
import re
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from hashlib import sha256
from typing import Annotated, Any, Literal
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

from fastapi import APIRouter, HTTPException
from psycopg.errors import (
    InvalidParameterValue,
    NoDataFound,
    ObjectNotInPrerequisiteState,
    ProgramLimitExceeded,
)
from psycopg.types.json import Jsonb
from pydantic import AfterValidator, AwareDatetime, Field, StringConstraints

from .auth import Identity
from .client_mail import ReadFailed, ReadRefused, check_reading
from .database import HOSTNAME, validate_database_url
from .domain import IsoDate, StrictModel
from .invoice_email import EmailRequest, _digest, _sender, envelope
from .invoice_words import amount_of
from .invoicing import compute_totals
from .mail import MailCredentialUnavailable
from .mailbox_send import Result, message_id, open_mailbox
from .mailbox_store import (
    MailboxSetup,
    MailboxStore,
    MailboxView,
    mailbox_database,
    mailbox_setup,
    person,
)
from .mailbox_vault import MailboxProvider, PasswordAccess

VERSION = "2026-12-23"  # the page a person accepts. Change it with the page, and everyone is asked again.
PATH = "/api/v1/follow-ups"
OFF = "Automatic follow-ups aren't available yet."
LOGIN = re.compile(r"postgres(?:ql)?://vayad_follow_up_login(?:\.[a-z0-9]+)?[:@]")
DAYS_BEFORE, DAYS_AFTER = timedelta(days=3), timedelta(days=7)

First = Literal["before", "due", "after"]
Action = Literal["pause", "continue", "remove"]


# ---- Settings --------------------------------------------------------------------------------------

@dataclass(frozen=True)
class FollowUpSetup:
    mailboxes: MailboxSetup
    database_url: str = field(repr=False)
    providers: tuple[MailboxProvider, ...]
    origin: str  # where the client's page is


def follow_up_setup() -> FollowUpSetup | None:
    """None, and so off, until every setting is present and valid. Reading Gmail has a switch of its own."""
    mailboxes, url = mailbox_setup(), os.getenv("VAYAD_FOLLOW_UP_DATABASE_URL", "").strip()
    if mailboxes is None or os.getenv("VAYAD_FOLLOW_UPS_ENABLED") != "1" or not LOGIN.match(url):
        return None
    try:
        validate_database_url(url)
    except ValueError:
        return None
    google: tuple[MailboxProvider, ...] = ("gmail",) if "gmail" in mailboxes.clients and os.getenv("VAYAD_GMAIL_READING_ENABLED") == "1" else ()
    microsoft: tuple[MailboxProvider, ...] = ("outlook",) if "outlook" in mailboxes.clients else ()
    return FollowUpSetup(mailboxes, url, (*google, *microsoft, "yahoo", "icloud", "other"),
                         os.getenv("VAYAD_PUBLIC_ORIGIN", "").rstrip("/"))


def require_follow_ups(provider: MailboxProvider | None = None) -> FollowUpSetup:
    setup = follow_up_setup()
    if setup is None or (provider is not None and provider not in setup.providers):
        raise HTTPException(503, OFF)
    return setup


def require_current(version: str) -> None:
    if version != VERSION:
        raise HTTPException(409, "This page has changed. Read it again before you agree.")


def choice_token(state_key: bytes, follow_up: UUID) -> str:
    """The secret in the client's link. The database keeps only its fingerprint."""
    return base64.urlsafe_b64encode(hmac.digest(state_key, b"follow-up-choice:" + follow_up.bytes, "sha256")).decode().rstrip("=")


def reminder_days(due: date, today: date) -> dict[First, date]:
    """Three days before, on the day and a week after. A day that isn't in the future is left out."""
    if due <= today:
        return {"after": today + DAYS_AFTER}
    days: dict[First, date] = {"before": due - DAYS_BEFORE, "due": due, "after": due + DAYS_AFTER}
    return {kind: day for kind, day in days.items() if day > today}


# ---- Shapes ----------------------------------------------------------------------------------------

def _zone(value: str) -> str:
    try:
        ZoneInfo(value)
    except (KeyError, ValueError, OSError):
        raise ValueError("Unknown time zone") from None
    return value


Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500, pattern=r"^[^\x00-\x08\x0b-\x1f\x7f]*$")]


class PlannedReminder(StrictModel):
    kind: First
    on: IsoDate
    text: Text


def _different(reminders: list[PlannedReminder]) -> list[PlannedReminder]:
    if len({reminder.kind for reminder in reminders}) != len(reminders):
        raise ValueError("Each reminder can be planned once")
    return reminders


class FollowUpPlan(StrictModel):
    """Exactly what the person saw: the days, and every text that can go out."""
    time_zone: Annotated[str, StringConstraints(min_length=1, max_length=64), AfterValidator(_zone)]
    reminders: Annotated[list[PlannedReminder], Field(min_length=1, max_length=3), AfterValidator(_different)]
    weekly: Text = Field(description="After the client asks for more time, at most four times.")
    chosen: Text = Field(description="On the day the client chose to pay.")


class NewFollowUp(StrictModel):
    email: EmailRequest = Field(description="The email that was just sent, unchanged. It is recognized, not stored.")
    plan: FollowUpPlan


class FollowUp(StrictModel):
    id: Annotated[UUID, Field(strict=False)]
    mailbox: str
    client: str
    label: str
    amount: str
    due_date: IsoDate
    status: Literal["active", "paused", "ended"]
    reason: Literal["person", "paid", "question", "stop", "unclear", "refused", "finished"] | None
    problem: Literal["check_failed", "send_failed", "unknown"] | None
    checked_at: Annotated[AwareDatetime, Field(strict=False)] | None
    more_time_at: Annotated[AwareDatetime, Field(strict=False)] | None
    pay_on: IsoDate | None
    created_at: Annotated[AwareDatetime, Field(strict=False)]
    next_on: IsoDate | None
    last_sent_on: IsoDate | None


class FollowUps(StrictModel):
    available: bool
    version: str = Field(default=VERSION, description="The page a person accepts before Vayad reads a client's emails.")
    paused: bool
    providers: list[MailboxProvider] = Field(description="The mailboxes that can be read when the person agrees.")
    items: list[FollowUp]


class PauseAll(StrictModel):
    paused: bool


class ReadingAcceptance(StrictModel):
    version: Annotated[str, StringConstraints(max_length=32)]
    incoming: Annotated[str, StringConstraints(max_length=253, pattern=f"^{HOSTNAME.pattern}$")] | None = Field(
        default=None, description="The incoming (IMAP) server. Needed only for another mailbox.")


# ---- Database --------------------------------------------------------------------------------------

def _all(store: MailboxStore, setup: FollowUpSetup) -> FollowUps:
    found: dict[str, Any] = store.call("select vayad_private.list_follow_ups(%s,%s,%s)")
    return FollowUps(available=True, paused=found["paused"], providers=list(setup.providers),
                     items=[FollowUp.model_validate(item) for item in found["items"]])


def _start(store: MailboxStore, *values: object) -> FollowUp:
    try:
        return FollowUp.model_validate(store.call("select vayad_private.start_follow_up(%s,%s,%s,%s,%s,%s,%s,%s,%s)", *values))
    except NoDataFound:
        raise HTTPException(409, "Email the client first. Follow-ups start only after an email was sent.") from None
    except ObjectNotInPrerequisiteState:
        raise HTTPException(409, "Turn on follow-ups for this mailbox first.") from None
    except ProgramLimitExceeded:
        raise HTTPException(409, "You have 200 follow-ups running. End one before you add another.") from None
    except InvalidParameterValue:
        raise HTTPException(422, "Check the time zone and the dates of the reminders.") from None


# ---- Routes ----------------------------------------------------------------------------------------

router = APIRouter(prefix=PATH)
ERRORS: dict[int | str, dict[str, Any]] = {
    401: {"description": "Verified session required"},
    403: {"description": "A personal workspace is required, and Premium to start or continue"},
    404: {"description": "The follow-up or mailbox no longer exists"},
    409: {"description": "The email was not sent, the page or the dates changed, or reading was not accepted"},
    422: {"description": "Invalid details, or the mailbox did not accept them"},
    429: {"description": "Ten tries in an hour"},
    502: {"description": "The mail provider could not be reached"},
    503: {"description": "Follow-ups are not available"},
}


@router.get("", operation_id="listFollowUps", responses=ERRORS)
def list_follow_ups(user: Identity) -> FollowUps:
    who, setup = person(user, premium=False), follow_up_setup()
    if setup is None:
        return FollowUps(available=False, paused=False, providers=[], items=[])
    with mailbox_database(setup.mailboxes, who) as store:
        return _all(store, setup)


@router.post("", operation_id="startFollowUp", responses=ERRORS)
def start_follow_up(request: NewFollowUp, user: Identity) -> FollowUp:
    """Follow up an email that this person's mailbox accepted. Asking twice returns the first one."""
    who, setup = person(user, premium=True), require_follow_ups()
    sender, email, plan = _sender(user), request.email, request.plan
    due = email.draft.invoice.due_date
    if email.mailbox_id is None:
        raise HTTPException(422, "Follow-ups work with an email sent from your own mailbox.")
    if due is None:
        raise HTTPException(422, "Add a due date to this invoice first.")
    days = reminder_days(due, datetime.now(ZoneInfo(plan.time_zone)).date())
    if any(days.get(reminder.kind) != reminder.on for reminder in plan.reminders):
        raise HTTPException(409, "The reminder dates have changed. Check them again.")
    box = open_mailbox(setup.mailboxes, who, email.mailbox_id).box
    if box.provider not in setup.providers:
        raise HTTPException(503, OFF)
    head = envelope(email.draft, sender, box.address, own_mailbox=True)
    totals, digest, new = compute_totals(email.draft.invoice), _digest(sender, email), uuid4()
    texts: dict[str, str] = {reminder.kind: reminder.text for reminder in plan.reminders}
    details = {
        "mailbox_address": box.address, "client_address": email.to, "business": head.sender, "subject": head.subject,
        "label": (email.draft.draft_number or "Invoice")[:80], "message_id": message_id(digest, box.address),
        "amount": f"{email.draft.invoice.currency} {amount_of(totals.total, len(totals.total.partition('.')[2]))}",
        "due_date": str(due), "time_zone": plan.time_zone,
        # A date the client chooses is followed by one more "after" reminder, so there is always a text for it.
        "wording": {"after": plan.weekly, **texts, "weekly": plan.weekly, "chosen": plan.chosen},
    }
    fingerprint = sha256(choice_token(setup.mailboxes.state_key, new).encode()).digest()
    steps = [{"send_on": str(reminder.on), "kind": reminder.kind} for reminder in plan.reminders]
    with mailbox_database(setup.mailboxes, who) as store:
        return _start(store, new, digest, fingerprint, VERSION, Jsonb(details), Jsonb(steps))


@router.post("/pause-all", operation_id="pauseFollowUps", responses=ERRORS)
def pause_all(request: PauseAll, user: Identity) -> FollowUps:
    who, setup = person(user, premium=not request.paused), require_follow_ups()
    with mailbox_database(setup.mailboxes, who) as store:
        store.call("select vayad_private.pause_follow_ups(%s,%s,%s,%s)", request.paused)
        return _all(store, setup)


@router.post("/mailboxes/{mailbox_id}", operation_id="acceptMailboxReading", responses=ERRORS)
def accept_reading(mailbox_id: UUID, request: ReadingAcceptance, user: Identity) -> MailboxView:
    """For a mailbox with an app password. The inbox is opened once to prove that it works; no email is looked at."""
    who, setup = person(user, premium=True), require_follow_ups()
    require_current(request.version)
    stored = open_mailbox(setup.mailboxes, who, mailbox_id)
    provider = stored.box.provider
    if provider in ("gmail", "outlook"):
        raise HTTPException(409, "Agree through the sign-in page of this mailbox.")
    if (provider == "other") != (request.incoming is not None):
        raise HTTPException(422, "Enter the incoming mail server of this mailbox.")
    with mailbox_database(setup.mailboxes, who) as store:
        if not store.may_try():
            raise HTTPException(429, "You've tried ten times this hour. Try again later.")
        try:
            access = store.open(stored)
        except MailCredentialUnavailable:
            raise Result.RECONNECT.error(stored.box.address) from None
    if not isinstance(access, PasswordAccess):
        raise Result.RECONNECT.error(stored.box.address)
    access = access.model_copy(update={"incoming": request.incoming})
    try:
        check_reading(provider, access)
    except ReadRefused:
        raise HTTPException(422, "The mailbox didn't accept this app password for reading. Make a new one and connect again.") from None
    except ReadFailed:
        raise HTTPException(502, "Vayad couldn't open the inbox. Nothing changed. Try again in a moment.") from None
    with mailbox_database(setup.mailboxes, who) as store:
        accepted = store.accept_reading(mailbox_id, VERSION) if store.renew(stored, access) else None
    if accepted is None:
        raise HTTPException(404, "That mailbox is no longer connected.")
    return accepted


@router.post("/{follow_up_id}/{action}", operation_id="changeFollowUp", responses=ERRORS)
def change_follow_up(follow_up_id: UUID, action: Action, user: Identity) -> FollowUps:
    """Pausing and removing never need a plan."""
    who, setup = person(user, premium=action == "continue"), require_follow_ups()
    with mailbox_database(setup.mailboxes, who) as store:
        if store.call("select vayad_private.change_follow_up(%s,%s,%s,%s,%s)", follow_up_id, action) is not True:
            raise HTTPException(404, "That follow-up no longer exists.")
        listed = _all(store, setup)
        if action == "continue" and any(item.id == follow_up_id and item.reason == "stop" for item in listed.items):
            raise HTTPException(409, "This client wants no reminders, so Vayad doesn’t email them either.")
        return listed
