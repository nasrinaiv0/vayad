"""WhatsApp Business Platform, Meta's Cloud API. Outside a chat only a text that Meta approved before is delivered."""
from __future__ import annotations

import hmac
import json
from hashlib import sha256
from typing import Literal
from urllib.parse import urlencode

from pydantic import Field

from ..domain import StrictModel
from .stop_words import meaning
from .wire import Account, Call, Notice, Refused, Sent, Wire, ask, deliver, field_of, text_of

BASE = "https://graph.facebook.com/v27.0/"
SIGNATURE_HEADER = "x-hub-signature-256"
RECONNECT = frozenset({0, 3, 10, 190, 131005, 131031, 131042, 131045, 133010})
LATER = frozenset({4, 17, 80007, 130429, 131048, 131056, 131057, 133016})
NO_ADDRESS = frozenset({131021, 131026, 131030})


class WhatsAppAccess(StrictModel):
    provider: Literal["whatsapp"] = "whatsapp"
    token: str = Field(repr=False, pattern=r"^[A-Za-z0-9._|-]{20,1000}$")
    app_secret: str = Field(repr=False, pattern=r"^[0-9a-f]{32}$")
    phone_id: str = Field(pattern=r"^[0-9]{5,25}$")
    template: str = Field(pattern=r"^[a-z0-9_]{1,120}$")
    language: str = Field(pattern=r"^[a-z]{2,3}(_[A-Z]{2})?$")


def _bearer(access: WhatsAppAccess) -> dict[str, str]:
    return {"Authorization": "Bearer " + access.token}


def check(wire: Wire, access: WhatsAppAccess) -> Account:
    """Reads the number's name. Meta checks the app secret in the same question."""
    proof = hmac.new(access.app_secret.encode(), access.token.encode(), sha256).hexdigest()
    query = urlencode({"fields": "display_phone_number,verified_name", "appsecret_proof": proof})
    reply = ask(wire, Call("GET", f"{BASE}{access.phone_id}?{query}", _bearer(access)), "WhatsApp")
    if reply.status != 200:
        if "appsecret_proof" in str(field_of(reply.json(), "error", "message")):
            raise Refused("The app secret doesn’t belong to this token. Copy it from your app’s basic settings at Meta.")
        raise Refused("WhatsApp doesn’t accept this number ID and token. Copy both again from your app at Meta.")
    number, name = text_of(field_of(reply.json(), "display_phone_number")), text_of(field_of(reply.json(), "verified_name"))
    if not number:
        raise Refused("WhatsApp doesn’t accept this number ID and token. Copy both again from your app at Meta.")
    return Account(name or number, access.phone_id, {"number": number, "template": access.template, "language": access.language})


def send(wire: Wire, access: WhatsAppAccess, to: str, values: tuple[str, ...]) -> Sent:
    body = {
        "messaging_product": "whatsapp", "recipient_type": "individual", "to": to.removeprefix("+"), "type": "template",
        "template": {"name": access.template, "language": {"code": access.language},
                     "components": [{"type": "body", "parameters": [{"type": "text", "text": value} for value in values]}]},
    }
    reply = deliver(wire, Call("POST", f"{BASE}{access.phone_id}/messages", {**_bearer(access), "Content-Type": "application/json"}, json.dumps(body).encode()))
    if isinstance(reply, Sent):
        return reply
    answer = reply.json()
    if reply.status == 200:
        number, client = field_of(answer, "messages", 0, "id"), field_of(answer, "contacts", 0, "wa_id")
        known_as = "+" + client if isinstance(client, str) and client.isdecimal() and len(client) <= 20 else None
        return Sent("accepted", number[:200], known_as=known_as) if isinstance(number, str) and number else Sent("unknown", known_as=known_as)
    code = field_of(answer, "error", "code")
    if reply.status == 401 or code in RECONNECT or (isinstance(code, int) and 200 <= code <= 299):
        return Sent("reconnect")
    if code in LATER:
        return Sent("later")
    if code in NO_ADDRESS:
        return Sent("refused", reason="address")
    return Sent("refused", reason="text" if isinstance(code, int) and 132000 <= code <= 132999 else "other")


def signed(headers: dict[str, str], access: WhatsAppAccess, body: bytes) -> bool:
    expected = "sha256=" + hmac.new(access.app_secret.encode(), body, sha256).hexdigest()
    return hmac.compare_digest(headers.get(SIGNATURE_HEADER, "").encode(), expected.encode())


def notices(body: object, phone_id: str) -> list[Notice]:
    found: list[Notice] = []
    for entry in _list(field_of(body, "entry")):
        for change in _list(field_of(entry, "changes")):
            value = field_of(change, "value")
            if field_of(value, "metadata", "phone_number_id") != phone_id:
                continue
            for message in _list(field_of(value, "messages")):
                number, sender = field_of(message, "id"), field_of(message, "from")
                if isinstance(number, str) and isinstance(sender, str):
                    said = field_of(message, "text", "body") or field_of(message, "button", "text") or field_of(message, "interactive", "button_reply", "title")
                    found.append(Notice(number, meaning(said), "+" + sender.removeprefix("+")))
            for status in _list(field_of(value, "statuses")):
                number, state = field_of(status, "id"), field_of(status, "status")
                if isinstance(number, str) and state == "failed":
                    found.append(Notice(number + ":failed", "failed", reference=number[:200]))
    return found


def _list(value: object) -> list[object]:
    return value[:50] if isinstance(value, list) else []
