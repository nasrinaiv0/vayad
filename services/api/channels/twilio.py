"""SMS through Twilio, for countries Semaphore doesn't reach. Twilio itself also ends a chat when someone writes STOP."""
from __future__ import annotations

import base64
import hmac
from collections.abc import Sequence
from hashlib import sha1
from typing import Literal
from urllib.parse import urlencode

from pydantic import Field

from ..domain import StrictModel
from .stop_words import meaning
from .wire import Account, Call, Notice, Refused, Sent, Wire, ask, deliver, field_of, text_of

BASE = "https://api.twilio.com/2010-04-01/Accounts/"
SIGNATURE_HEADER = "x-twilio-signature"
NEWER_SIGNATURE_HEADER = "x-twilio-webhooks-signature-settings"
STOPPED = 21610
NO_ADDRESS = frozenset({21211, 21214, 21217, 21408, 21612, 21614})
RECONNECT = frozenset({20003, 20005, 21606, 21659, 21660})


class TwilioAccess(StrictModel):
    provider: Literal["twilio"] = "twilio"
    account: str = Field(pattern=r"^AC[0-9a-f]{32}$")
    token: str = Field(repr=False, pattern=r"^[0-9a-f]{32}$")
    sender: str = Field(pattern=r"^(\+[1-9][0-9]{6,14}|MG[0-9a-f]{32}|[A-Za-z0-9 ]{2,11})$")


def can_answer(sender: str) -> bool:
    """Whether a client can reply. Not to a name, and a Messaging Service may only have names."""
    return sender.startswith("+")


def _basic(access: TwilioAccess) -> dict[str, str]:
    return {"Authorization": "Basic " + base64.b64encode(f"{access.account}:{access.token}".encode()).decode()}


def check(wire: Wire, access: TwilioAccess) -> Account:
    reply = ask(wire, Call("GET", f"{BASE}{access.account}.json", _basic(access)), "Twilio")
    if reply.status != 200 or field_of(reply.json(), "sid") != access.account:
        raise Refused("Twilio doesn’t accept this account SID and token. Copy both again from your Twilio console.")
    if field_of(reply.json(), "status") != "active":
        raise Refused("This Twilio account isn’t active. Check it in your Twilio console.")
    name = text_of(field_of(reply.json(), "friendly_name"))
    return Account((name if access.sender.startswith("MG") else access.sender) or access.sender, access.sender)


def send(wire: Wire, access: TwilioAccess, to: str, text: str) -> Sent:
    sender = "MessagingServiceSid" if access.sender.startswith("MG") else "From"
    form = urlencode({"To": to, sender: access.sender, "Body": text}).encode()
    reply = deliver(wire, Call("POST", f"{BASE}{access.account}/Messages.json", {**_basic(access), "Content-Type": "application/x-www-form-urlencoded"}, form))
    if isinstance(reply, Sent):
        return reply
    answer = reply.json()
    if reply.status in (200, 201):
        number, state = field_of(answer, "sid"), field_of(answer, "status")
        if not isinstance(number, str) or not number:
            return Sent("unknown")
        return Sent("refused", number[:200], "other") if state in ("failed", "undelivered", "canceled") else Sent("accepted", number[:200])
    code = field_of(answer, "code")
    if code == STOPPED:
        return Sent("stopped")
    if reply.status == 401 or code in RECONNECT:
        return Sent("reconnect")
    return Sent("refused", reason="address" if code in NO_ADDRESS else "other")


def signed(headers: dict[str, str], access: TwilioAccess, url: str, form: Sequence[tuple[str, str]]) -> bool:
    """Twilio signs the address with every field in order. A signature made with another key is not accepted."""
    if NEWER_SIGNATURE_HEADER in headers:
        return False
    told = url + "".join(name + value for name, value in sorted(set(form)))
    expected = base64.b64encode(hmac.new(access.token.encode(), told.encode(), sha1).digest())
    return hmac.compare_digest(headers.get(SIGNATURE_HEADER, "").encode(), expected)


def notices(form: Sequence[tuple[str, str]]) -> list[Notice]:
    said = dict(form)
    number, sender = said.get("MessageSid", ""), said.get("From", "")
    if not number or not sender:
        return []
    known: dict[str, Literal["stop", "again"]] = {"STOP": "stop", "START": "again"}  # Twilio's own list, also in other languages
    return [Notice(number, known.get(said.get("OptOutType", "")) or meaning(said.get("Body")), sender)]
