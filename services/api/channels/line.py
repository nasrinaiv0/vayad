"""LINE's Messaging API for an Official Account. It can only write to someone who added the account."""
from __future__ import annotations

import base64
import hmac
import json
import re
from hashlib import sha256
from typing import Literal
from urllib.parse import quote

from pydantic import Field

from ..domain import StrictModel
from .stop_words import meaning
from .wire import Account, Call, Notice, Refused, Sent, Wire, ask, deliver, field_of, text_of

BASE = "https://api.line.me/v2/bot/"
SIGNATURE_HEADER = "x-line-signature"
LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # nothing that looks like something else
CODE = re.compile(f"(?=[A-Z]*[2-9])[{LETTERS}]{{8}}")  # a digit, so that no word is one


class LineAccess(StrictModel):
    provider: Literal["line"] = "line"
    token: str = Field(repr=False, pattern=r"^[A-Za-z0-9+/=._-]{40,1000}$")
    secret: str = Field(repr=False, pattern=r"^[0-9a-f]{32}$")


def _bearer(access: LineAccess) -> dict[str, str]:
    return {"Authorization": "Bearer " + access.token}


def check(wire: Wire, access: LineAccess) -> Account:
    reply = ask(wire, Call("GET", BASE + "info", _bearer(access)), "LINE")
    answer = reply.json()
    name, address, user = (text_of(field_of(answer, key)) for key in ("displayName", "basicId", "userId"))
    if reply.status != 200 or not re.fullmatch(r"@[A-Za-z0-9._-]{2,40}", address) or not user:
        raise Refused("LINE doesn’t accept this channel access token. Copy it again from LINE Developers.")
    return Account(name or address, address, {"user": user})


def send(wire: Wire, access: LineAccess, to: str, text: str, key: str) -> Sent:
    """The key makes LINE itself refuse a second copy of the same message."""
    body = json.dumps({"to": to, "messages": [{"type": "text", "text": text}]}).encode()
    reply = deliver(wire, Call("POST", BASE + "message/push", {**_bearer(access), "Content-Type": "application/json", "X-Line-Retry-Key": key}, body))
    if isinstance(reply, Sent):
        return reply
    if reply.status in (200, 409):  # 409: LINE already has it
        number = field_of(reply.json(), "sentMessages", 0, "id")
        return Sent("accepted", number[:200] if isinstance(number, str) else None)
    if reply.status in (401, 403):
        return Sent("reconnect")
    return Sent("refused", reason="other")


def link(address: str) -> str:
    """Opens the business in LINE, where the client can add it."""
    return f"https://line.me/R/ti/p/{quote(address)}"


def signed(headers: dict[str, str], access: LineAccess, body: bytes) -> bool:
    expected = base64.b64encode(hmac.new(access.secret.encode(), body, sha256).digest())
    return hmac.compare_digest(headers.get(SIGNATURE_HEADER, "").encode(), expected)


def notices(body: object) -> list[Notice]:
    events = field_of(body, "events")
    found: list[Notice] = []
    for event in events[:100] if isinstance(events, list) else []:
        number, sender, kind = field_of(event, "webhookEventId"), field_of(event, "source", "userId"), field_of(event, "type")
        if not isinstance(number, str) or not isinstance(sender, str) or field_of(event, "source", "type") != "user":
            continue
        said = field_of(event, "message", "text")
        means = meaning(said)
        if kind == "unfollow":
            found.append(Notice(number, "blocked", sender))
        elif kind == "message" and means == "other" and isinstance(said, str) and CODE.fullmatch(said.strip().upper()):
            found.append(Notice(number, "start", sender, said.strip().upper()))
        else:
            found.append(Notice(number, means, sender))
    return found
