"""The page where a client says yes to reminders in an app, and where they stop them.

The client has no account: the secret in their link is the key. It arrives in the request body, because the link keeps it
after "#", out of addresses and logs. The page always shows a way to stop, also when nothing can be sent.
"""
from __future__ import annotations

import logging
import secrets
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Annotated, Any, Literal

import psycopg
from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field, StringConstraints

from .channels import Way, line, telegram
from .channels.accounts import MessageSetup, fingerprint, message_setup
from .channels.records import Records, message_records
from .channels.words import WORDING
from .domain import StrictModel
from .public_pages import public_page

router = APIRouter(prefix="/api/v1/reminders", dependencies=[Depends(public_page)])
log = logging.getLogger("vayad.messages")

OFF = "This page is unavailable right now. Write to the business to stop their messages."
CLOSED = "This link is no longer open. Nothing is sent to you."
REASONS = {
    "missing": (404, CLOSED),
    "closed": (409, "This isn’t possible right now. Nothing is sent to you."),
    "zone": (422, "Your device didn’t tell us its time zone. Check its clock settings and try again."),
    "country": (409, "Automatic reminders aren’t possible in your country. Nothing is sent to you."),
    # The business has this link too, so a client who stopped starts again from their own number or chat.
    "reply": (409, "Send START to {number} from your own phone to get these reminders again."),
    "elsewhere": (409, "You stopped these reminders with a message. Send START in the same chat first, then come back to this page."),
}
ERRORS: dict[int | str, dict[str, Any]] = {
    404: {"description": "The link is not open"}, 409: {"description": "Reminders can't be switched on here"},
    422: {"description": "Invalid link or time zone"}, 429: {"description": "Too many tries in a minute"},
    503: {"description": "Reminders in apps are not available"},
}


class ReminderLink(StrictModel):
    token: Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{43}$")]


class ReminderYes(ReminderLink):
    time_zone: Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_+/-]{1,64}$")] = Field(
        description="From the client's own device, so that nothing arrives at night.")


class ReminderChoice(StrictModel):
    way: Way
    business: str
    sender: str = Field(description="The name a reminder comes from in the app or text message.")
    address: str
    number: str = Field(description="The client's own number with its middle hidden. Empty for Telegram and LINE.")
    state: Literal["asked", "waiting", "agreed", "stopped"] = Field(
        description="waiting: the client said yes and still has to open the chat, so nothing is sent yet.")
    open: bool = Field(description="False while the business can't send here. Stopping always works.")
    link: str | None = Field(default=None, description="Opens the chat, right after the client said yes.")
    code: str | None = Field(default=None, description="LINE only: the client sends this once, so that Vayad knows the chat is theirs.")


@contextmanager
def _database() -> Iterator[tuple[Records, MessageSetup]]:
    setup = message_setup()
    if setup is None:
        raise HTTPException(503, OFF)
    try:
        with message_records(setup) as db:
            yield db, setup
    except (psycopg.Error, OSError, ValueError) as error:
        log.warning("reminder page storage failed (%s)", type(error).__name__)
        raise HTTPException(503, OFF) from None


def _view(db: Records, setup: MessageSetup, key: bytes, code: str = "") -> ReminderChoice:
    row = db.execute("select vayad_private.read_message_agreement(%s, %s)", (key, list(setup.on))).fetchone()
    if row is None or row[0] is None:
        raise HTTPException(404, CLOSED)
    found = dict(row[0])
    way, address, number = found.pop("channel"), found.pop("address"), found.pop("details").get("number", "")
    page = ReminderChoice(way=way, address=number if way == "whatsapp" else address, **found)
    if page.state != "waiting" or not code:
        return page
    link = telegram.link(address, code) if way == "telegram" else line.link(address)
    return page.model_copy(update={"link": link, "code": code if way == "line" else None})


def _code(way: Way) -> str:
    """Telegram carries it in the link. In LINE the client types or pastes it, so that one is short and opens for a day."""
    if way != "line":
        return secrets.token_urlsafe(24)
    code = "".join(secrets.choice(line.LETTERS) for _ in range(8))
    return code if line.CODE.fullmatch(code) else _code(way)


@router.post("/lookup", operation_id="readReminderChoice", responses=ERRORS)
def read_choice(request: ReminderLink) -> ReminderChoice:
    """Only reads, so an app that opens the link for a preview changes nothing."""
    with _database() as (db, setup):
        return _view(db, setup, fingerprint(request.token))


@router.post("/agree", operation_id="agreeToReminders", responses=ERRORS)
def agree(request: ReminderYes) -> ReminderChoice:
    key = fingerprint(request.token)
    with _database() as (db, setup):
        page = _view(db, setup, key)
        code = _code(page.way)
        row = db.execute("select vayad_private.agree_messages(%s, %s, %s, %s, %s)", (key, request.time_zone, WORDING, fingerprint(code), list(setup.on))).fetchone()
        answer = row[0] if row else "missing"
        if answer not in ("agreed", "waiting"):
            status, why = REASONS[answer]
            raise HTTPException(status, why.format(number=page.address))
        return _view(db, setup, key, code)


@router.post("/stop", operation_id="stopReminders", responses=ERRORS)
def stop(request: ReminderLink) -> ReminderChoice:
    """Stops every automatic reminder from this business, in every app and by email."""
    key = fingerprint(request.token)
    with _database() as (db, setup):
        row = db.execute("select vayad_private.stop_messages(%s)", (key,)).fetchone()
        if row != (True,):
            raise HTTPException(404, CLOSED)
        return _view(db, setup, key)
