"""One bounded HTTPS request to a message service, and the plain result of a send.

An answer that never arrived is not the same as a message that was never sent. `NoAnswer.sent` keeps them apart, so an
unclear one is never tried again by itself.
"""
from __future__ import annotations

import json
from collections.abc import Callable
from contextlib import closing
from dataclasses import dataclass, field
from http.client import HTTPException, HTTPSConnection
from ssl import create_default_context
from typing import Any, Literal, NamedTuple
from urllib.parse import urlsplit

HOSTS = frozenset({"api.telegram.org", "graph.facebook.com", "api.line.me", "api.semaphore.co", "api.twilio.com"})
TIMEOUT_SECONDS = 5.0
MAX_REQUEST_BYTES = 32_768
MAX_RESPONSE_BYTES = 65_536


@dataclass(frozen=True)
class Call:
    method: Literal["GET", "POST"]
    url: str = field(repr=False)  # two services put their key in it
    headers: dict[str, str] = field(repr=False, default_factory=dict)
    body: bytes | None = field(repr=False, default=None)


class Reply(NamedTuple):
    status: int
    body: bytes

    def json(self) -> Any:
        """Whatever the service wrote, or None when it can't be read. The caller checks every field it uses."""
        try:
            return json.loads(self.body)
        except ValueError, RecursionError:
            return None


class NoAnswer(Exception):
    """The service didn't answer. `sent` says whether the message may have reached it."""

    def __init__(self, *, sent: bool) -> None:
        super().__init__("The message service didn't answer")
        self.sent = sent


Wire = Callable[[Call], Reply]


def https(call: Call) -> Reply:
    """Never follows a redirect, and never puts the address into an error or a log."""
    parts = urlsplit(call.url)
    if parts.scheme != "https" or parts.hostname not in HOSTS or parts.port or parts.username or parts.fragment:
        raise ValueError("Address is outside the approved message services")
    if call.body is not None and len(call.body) > MAX_REQUEST_BYTES:
        raise ValueError("Request is too large")
    path = parts.path + ("?" + parts.query if parts.query else "")
    sent = False
    try:
        with closing(HTTPSConnection(parts.hostname, timeout=TIMEOUT_SECONDS, context=create_default_context())) as connection:
            connection.connect()
            sent = True  # from here on the service may have the message, whatever happens next
            connection.request(call.method, path, body=call.body, headers=call.headers)
            with connection.getresponse() as response:
                body = response.read(MAX_RESPONSE_BYTES + 1)
                return Reply(response.status, body if len(body) <= MAX_RESPONSE_BYTES else b"")
    except HTTPException, OSError:
        raise NoAnswer(sent=sent) from None


Result = Literal["accepted", "unknown", "refused", "later", "reconnect", "blocked", "stopped"]
"""accepted: the service took it, which is not the same as delivered. unknown: it may be out. later: it surely isn't, try
again. reconnect: the account's access no longer works. blocked: the client closed this chat. stopped: the client said stop."""


class Sent(NamedTuple):
    result: Result
    reference: str | None = None
    reason: Literal["address", "text", "other"] | None = None
    known_as: str | None = None
    """How the service writes the client's number, when it says so. A reply comes from this one."""


@dataclass(frozen=True)
class Account:
    """What the service says about a connected account. Nothing in it is secret."""

    name: str
    address: str
    details: dict[str, str] = field(default_factory=dict)


class Refused(Exception):
    """The service doesn't accept what the person typed. The message is written for them."""


class Notice(NamedTuple):
    """One thing a service told Vayad, after its signature was checked."""

    event: str  # the service's own number for it, so a repeat does nothing
    kind: Literal["other", "start", "again", "stop", "unsure", "blocked", "failed"]
    sender: str = ""
    code: str = ""
    reference: str = ""


UNCLEAR = "didn’t answer. Try again in a minute."


def ask(wire: Wire, call: Call, service: str) -> Reply:
    """A harmless question while connecting."""
    try:
        reply = wire(call)
    except NoAnswer:
        raise Refused(f"{service} {UNCLEAR}") from None
    if reply.status == 429 or reply.status >= 500:
        raise Refused(f"{service} {UNCLEAR}")
    return reply


def deliver(wire: Wire, call: Call) -> Reply | Sent:
    """Sends once. What every service means by silence, trouble or "too many" is the same."""
    try:
        reply = wire(call)
    except NoAnswer as lost:
        return Sent("unknown" if lost.sent else "later")
    if reply.status == 429:
        return Sent("later")
    if reply.status >= 500 or 300 <= reply.status < 400 or reply.status < 200:
        return Sent("unknown")
    return reply


def field_of(value: object, *path: str | int) -> Any:
    """A field deep in an answer, or None. Nothing outside is trusted to have the shape its manual promises."""
    for key in path:
        if isinstance(value, dict) and isinstance(key, str):
            value = value.get(key)
        elif isinstance(value, list) and isinstance(key, int) and key < len(value):
            value = value[key]
        else:
            return None
    return value


def text_of(value: object, limit: int = 120) -> str:
    """One clean line of a name, however the service wrote it."""
    return " ".join("".join(c if c.isprintable() else " " for c in value).split())[:limit] if isinstance(value, str) else ""
