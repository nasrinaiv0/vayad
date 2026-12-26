"""Where Telegram, WhatsApp, LINE and Twilio tell Vayad what a client wrote to a business.

Vayad listens for three things: the client opened the chat or wrote START, the client wants or may want no more
reminders, a message couldn't be delivered. Everything else a client writes is dropped and never stored or logged. A notice counts only when its signature
fits this one account, and only once. This works without the switches, so that a STOP is never lost.
"""
from __future__ import annotations

import hmac
import json
import logging
from collections.abc import Iterator
from contextlib import contextmanager
from hashlib import sha256
from typing import Annotated
from urllib.parse import parse_qsl
from uuid import UUID

import psycopg
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import JSONResponse, PlainTextResponse, Response

from ..mail import MailCredentialUnavailable
from . import line, telegram, twilio, whatsapp
from .accounts import (
    REPLIES_PATH,
    Access,
    Binding,
    MessageSetup,
    fingerprint,
    message_setup,
    unseal,
)
from .records import Records, message_records
from .wire import Notice

MAX_NOTICE_BYTES = 256 * 1024
router = APIRouter(prefix=REPLIES_PATH.removesuffix("/"))
log = logging.getLogger("vayad.messages")

STARTED = "You’ll get your reminders from {business} here. Reply STOP at any time to stop them."
NOT_STARTED = "This link is no longer open. Open your reminder page again and tap the button there."
STOPPED = "Done. You won’t get reminders here any more. Send START to get them again."
OTHER_CHAT = "You stopped these reminders from another chat. Send START there to get them again."


async def _raw(request: Request) -> bytes:
    return await request.body()


@contextmanager
def _records() -> Iterator[tuple[Records, MessageSetup]]:
    """A service tries again after a 503, so nothing is lost while the database is away."""
    setup = message_setup()
    if setup is None:
        raise HTTPException(503, "Unavailable")
    try:
        with message_records(setup) as db:
            yield db, setup
    except (psycopg.Error, OSError, ValueError, MailCredentialUnavailable) as error:
        log.warning("message notice failed (%s)", type(error).__name__)
        raise HTTPException(503, "Unavailable") from None


def _access(db: Records, setup: MessageSetup, account: UUID) -> Access:
    row = db.execute("select owner_id, provider, credential from vayad_private.read_message_account(%s)", (account,)).fetchone()
    if row is None:
        raise HTTPException(404, "Not found")
    return unseal(setup.keys, Binding(row[0], account, row[1]), bytes(row[2]))


def _json(body: bytes) -> object:
    try:
        return json.loads(body)
    except ValueError, RecursionError:
        raise HTTPException(400, "Invalid notice") from None


def _told(access: Access, setup: MessageSetup, account: UUID, headers: dict[str, str], body: bytes) -> list[Notice] | None:
    """What this notice says, or None when it isn't signed for this account. Nothing is read before the signature fits."""
    match access:
        case telegram.TelegramAccess():
            return telegram.notices(_json(body)) if telegram.signed(headers, setup.secret(account)) else None
        case whatsapp.WhatsAppAccess():
            return whatsapp.notices(_json(body), access.phone_id) if whatsapp.signed(headers, access, body) else None
        case line.LineAccess():
            return line.notices(_json(body)) if line.signed(headers, access, body) else None
        case twilio.TwilioAccess():
            try:
                form = parse_qsl(body.decode(), keep_blank_values=True, max_num_fields=100)
            except ValueError:
                raise HTTPException(400, "Invalid notice") from None
            return twilio.notices(form) if twilio.signed(headers, access, setup.replies(account), form) else None
        case _:
            return None  # Semaphore has no answers


def _answer(access: Access, notice: Notice, heard: dict[str, str]) -> Response | None:
    """Telegram sends the answer to its own notice on to the client, so Vayad doesn't have to call it."""
    if not isinstance(access, telegram.TelegramAccess) or not notice.sender or heard["answer"] == "repeated":
        return None
    match notice.kind, heard["answer"]:
        case "stop", _:
            said = STOPPED
        case ("start" | "again"), "agreed":
            said = STARTED.format(business=heard.get("business") or "this business")
        case "start", "elsewhere":
            said = OTHER_CHAT
        case "start", _:
            said = NOT_STARTED
        case _:
            return None
    return JSONResponse(telegram.answer(notice.sender, said))


@router.post("/{account_id}", include_in_schema=False)
def hear(account_id: UUID, request: Request, body: Annotated[bytes, Depends(_raw)]) -> Response:
    with _records() as (db, setup):
        access = _access(db, setup, account_id)
        notices = _told(access, setup, account_id, dict(request.headers), body)
        if notices is None:
            raise HTTPException(401, "Signature required")
        answer: Response | None = None
        # An empty notice still shows that the service reaches Vayad, which is what a new account waits for.
        for notice in notices or [Notice(sha256(body).hexdigest(), "other")]:
            row = db.execute("select vayad_private.hear_message(%s, %s, %s, %s, %s, %s)", (
                account_id, fingerprint(f"{access.provider}:{notice.event}"), notice.kind, notice.sender,
                fingerprint(notice.code) if notice.code else None, notice.reference)).fetchone()
            answer = answer or _answer(access, notice, row[0] if row else {"answer": "missing"})
    if access.provider == "twilio":
        return Response('<?xml version="1.0" encoding="UTF-8"?><Response/>', media_type="text/xml")
    return answer or JSONResponse({})


@router.get("/{account_id}", include_in_schema=False)
def prove(account_id: UUID, request: Request) -> Response:
    """WhatsApp asks once whether this address belongs to the business. The code next to it is the proof."""
    asked = request.query_params
    challenge = asked.get("hub.challenge", "")
    with _records() as (db, setup):
        whatsapps = isinstance(_access(db, setup, account_id), whatsapp.WhatsAppAccess)
        right = hmac.compare_digest(asked.get("hub.verify_token", "").encode(), setup.secret(account_id).encode())
    if not whatsapps or not right or asked.get("hub.mode") != "subscribe" or not challenge.isalnum() or len(challenge) > 200:
        raise HTTPException(403, "Not allowed")
    return PlainTextResponse(challenge)
