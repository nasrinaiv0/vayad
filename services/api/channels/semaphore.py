"""SMS in the Philippines through Semaphore. Texts go one way: a client can't answer them."""
from __future__ import annotations

import re
from typing import Literal
from urllib.parse import urlencode

from pydantic import Field

from ..domain import StrictModel
from .wire import Account, Call, Refused, Sent, Wire, ask, deliver, field_of, text_of

BASE = "https://api.semaphore.co/api/v4/"
PHILIPPINES = re.compile(r"\+639[0-9]{9}")


class SemaphoreAccess(StrictModel):
    provider: Literal["semaphore"] = "semaphore"
    key: str = Field(repr=False, pattern=r"^[A-Za-z0-9]{16,64}$")
    sender: str = Field(pattern=r"^[A-Za-z0-9][A-Za-z0-9 ]{0,10}$")


def check(wire: Wire, access: SemaphoreAccess) -> Account:
    """Reads which sender names the networks approved for this account."""
    reply = ask(wire, Call("GET", BASE + "account/sendernames?" + urlencode({"apikey": access.key})), "Semaphore")
    names = reply.json()
    if reply.status != 200 or not isinstance(names, list):
        raise Refused("Semaphore doesn’t accept this API key. Copy it again from your Semaphore account.")
    mine = next((name for name in names if text_of(field_of(name, "name")).casefold() == access.sender.strip().casefold()), None)
    if mine is None:
        raise Refused(f"Semaphore has no sender name “{access.sender}” for you. Ask for it in your Semaphore account first.")
    if text_of(field_of(mine, "status")).casefold() != "active":
        raise Refused(f"The networks haven’t approved the sender name “{access.sender}” yet. Connect it once they have.")
    name = text_of(field_of(mine, "name"))
    return Account(name, name)


def send(wire: Wire, access: SemaphoreAccess, to: str, text: str) -> Sent:
    if not PHILIPPINES.fullmatch(to):
        return Sent("refused", reason="address")
    form = urlencode({"apikey": access.key, "number": to.removeprefix("+"), "message": text, "sendername": access.sender}).encode()
    reply = deliver(wire, Call("POST", BASE + "messages", {"Content-Type": "application/x-www-form-urlencoded"}, form))
    if isinstance(reply, Sent):
        return reply
    if reply.status in (401, 403):
        return Sent("reconnect")
    answer = reply.json()
    number, state = field_of(answer, 0, "message_id"), text_of(field_of(answer, 0, "status")).casefold()
    if reply.status in (200, 201) and isinstance(number, int | str):
        return Sent("refused", str(number)[:200], "other") if state in ("failed", "refunded") else Sent("accepted", str(number)[:200])
    if isinstance(answer, dict) or reply.status >= 400:  # it names the field it didn't like
        return Sent("refused", reason="address" if field_of(answer, "number") else "text" if field_of(answer, "message") else "other")
    return Sent("unknown")
