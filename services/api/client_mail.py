"""Read one client's new emails, and nothing else. The only file in Vayad that reads a mailbox.

Every search names the client's address and a start time, and an email is opened only after its sender is confirmed.
The mailbox is opened read-only. The text stays in memory: it is never stored, logged or given to an AI.
"""
import base64
import binascii
import imaplib
import json
import logging
import re
import socket
import ssl
import time
from collections.abc import Callable, Iterator, Mapping, Sequence
from contextlib import closing
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from email import message_from_bytes, policy
from email.message import EmailMessage
from email.utils import getaddresses
from html.parser import HTMLParser
from http.client import HTTPException as HTTPTransportError
from http.client import HTTPSConnection
from typing import Any
from urllib.parse import urlencode

from .client_reply import ClientEmail
from .mail import valid_email
from .mailbox_smtp import Unreachable, public_address, tls_context
from .mailbox_vault import Access, MailboxProvider, OAuthAccess, PasswordAccess

log = logging.getLogger("vayad.follow_ups")

MAX_EMAILS = 10  # more new emails than this from one client is for the person to look at
MAX_RESPONSE = 4_000_000
MAX_MESSAGE = 300_000
TIMEOUT_S = 6.0
BUDGET_S = 14.0  # for one client, so one slow mailbox can't use up the whole run
IMAP_PORT = 993
MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")  # IMAP dates are always in English
IMAP_SERVERS: Mapping[MailboxProvider, str] = {"yahoo": "imap.mail.yahoo.com", "icloud": "imap.mail.me.com"}
GMAIL_HOST, GMAIL_PATH = "gmail.googleapis.com", "/gmail/v1/users/me/messages"
GRAPH_HOST, GRAPH_PATH = "graph.microsoft.com", "/v1.0/me/messages"
SEARCHABLE = re.compile(r"[A-Za-z0-9._%+'-]+@[A-Za-z0-9.-]+")
MESSAGE_ID = re.compile(r"[A-Za-z0-9_-]{1,64}")
ARRIVED = re.compile(rb'INTERNALDATE "([^"]+)"')


class ReadFailed(Exception):
    """The check didn't finish, so nobody knows whether the client wrote."""


class ReadRefused(Exception):
    """The provider no longer accepts this access. The person has to connect again."""


@dataclass(frozen=True)
class Reading:
    emails: list[ClientEmail] = field(default_factory=list, repr=False)
    complete: bool = True  # False when the client sent too many to go through


class _Budget:
    def __init__(self) -> None:
        self._end = time.monotonic() + BUDGET_S

    def check(self) -> None:
        if time.monotonic() > self._end:
            raise ReadFailed("time")


# ---- What an email says ----------------------------------------------------------------------------

class _Text(HTMLParser):
    """The words of an HTML email, without the message it answers."""
    BREAKS = frozenset({"br", "p", "div", "li", "tr", "h1", "h2", "h3"})
    HIDDEN = frozenset({"style", "script", "blockquote", "title"})
    VOID = frozenset({"br", "img", "hr", "input", "meta", "link", "col", "wbr", "area", "base", "source"})

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self._skipping: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag in self.BREAKS:
            self.parts.append("\n")
        quoted = "gmail_quote" in (dict(attrs).get("class") or "")
        if tag not in self.VOID and (self._skipping or quoted or tag in self.HIDDEN):
            self._skipping.append(tag)

    def handle_endtag(self, tag: str) -> None:
        if tag in self._skipping:
            while self._skipping.pop() != tag:
                pass
        if tag in self.BREAKS:
            self.parts.append("\n")

    def handle_data(self, data: str) -> None:
        if not self._skipping:
            self.parts.append(data.replace("\xa0", " "))


def _words(html: str) -> str:
    parser = _Text()
    parser.feed(html)
    parser.close()
    return "".join(parser.parts)


def _email(headers: Sequence[tuple[str, str]], text: str) -> ClientEmail:
    found = {name.lower(): value for name, value in headers}
    subject = found.get("subject", "")
    automatic = (found.get("auto-submitted", "no").split(";")[0].strip().lower() != "no"
                 or found.get("precedence", "").strip().lower() in ("auto_reply", "bulk", "list", "junk")
                 or any(name in found for name in ("x-autoreply", "x-autorespond", "list-unsubscribe", "list-id"))
                 or subject.lower().startswith(("automatic reply:", "out of office:", "auto:")))
    references = f"{found.get('in-reply-to', '')} {found.get('references', '')}".strip()
    # One character over the limit is enough for "too long to judge".
    return ClientEmail(subject=subject[:300], references=references[:4000], text=text[:MAX_MESSAGE], automatic=automatic)


def _from_client(sender: str, client: str) -> bool:
    people = getaddresses([sender])
    return len(people) == 1 and people[0][1].casefold() == client.casefold()


# ---- Google and Microsoft --------------------------------------------------------------------------

def _get(host: str, path: str, token: str, headers: dict[str, str]) -> tuple[int, bytes]:
    """One request to a fixed provider. It never follows a redirect."""
    with closing(HTTPSConnection(host, timeout=TIMEOUT_S, context=ssl.create_default_context())) as connection:
        connection.request("GET", path, headers={"Authorization": f"Bearer {token}", "Accept": "application/json", "User-Agent": "vayad-api", **headers})
        with connection.getresponse() as response:
            return response.status, response.read(MAX_RESPONSE + 1) if response.status == 200 else b""


fetch: Callable[[str, str, str, dict[str, str]], tuple[int, bytes]] = _get


def _json(host: str, path: str, token: str, headers: dict[str, str] | None = None) -> dict[str, Any]:
    try:
        status, body = fetch(host, path, token, headers or {})
    except (OSError, HTTPTransportError) as error:
        raise ReadFailed(type(error).__name__) from None
    if status == 401:
        raise ReadRefused("access ended")
    if status != 200 or len(body) > MAX_RESPONSE:
        raise ReadFailed(f"HTTP {status}")
    try:
        answer = json.loads(body)
    except (ValueError, RecursionError):
        raise ReadFailed("answer") from None
    if not isinstance(answer, dict):
        raise ReadFailed("answer")
    return answer


def _rows(value: object) -> list[tuple[str, str]]:
    rows = value if isinstance(value, list) else []
    return [(row["name"], row["value"]) for row in rows
            if isinstance(row, dict) and isinstance(row.get("name"), str) and isinstance(row.get("value"), str)]


def _charset(part: dict[str, Any]) -> str:
    kind = {name.lower(): value for name, value in _rows(part.get("headers"))}.get("content-type", "")
    named = re.search(r'charset="?([A-Za-z0-9_-]{1,40})', kind)
    return named[1] if named else "utf-8"


def _decode(data: bytes, charset: str) -> str:
    for name in ("utf-8", charset):
        try:
            return data.decode(name)
        except (UnicodeDecodeError, LookupError):
            continue
    return data.decode("latin-1")


def _gmail_parts(part: object, depth: int = 0) -> Iterator[tuple[str, str]]:
    if not isinstance(part, dict) or depth > 8:
        return
    body = part.get("body")
    data = body.get("data") if isinstance(body, dict) else None
    if isinstance(data, str) and not part.get("filename"):
        try:
            raw = base64.urlsafe_b64decode(data + "=" * (-len(data) % 4))
        except (binascii.Error, ValueError):
            raise ReadFailed("answer") from None
        yield str(part.get("mimeType", "")).lower(), _decode(raw, _charset(part))
    parts = part.get("parts")
    for inner in parts if isinstance(parts, list) else []:
        yield from _gmail_parts(inner, depth + 1)


def _best(parts: Sequence[tuple[str, str]]) -> str:
    plain = next((text for kind, text in parts if kind == "text/plain"), None)
    if plain is not None:
        return plain
    return next((_words(text) for kind, text in parts if kind == "text/html"), "")


def _gmail(token: str, client: str, since: datetime, budget: _Budget) -> Reading:
    query = urlencode({"q": f'from:"{client}" after:{int(since.timestamp())}', "maxResults": MAX_EMAILS + 1})
    page = _json(GMAIL_HOST, f"{GMAIL_PATH}?{query}", token)
    if "nextPageToken" in page:
        return Reading(complete=False)
    if "messages" not in page and page.get("resultSizeEstimate") != 0:
        raise ReadFailed("answer")
    listed = page.get("messages", [])
    if not isinstance(listed, list) or any(
            not isinstance(row, dict) or not isinstance(row.get("id"), str) or not MESSAGE_ID.fullmatch(row["id"]) for row in listed):
        raise ReadFailed("answer")
    if len(listed) > MAX_EMAILS:
        return Reading(complete=False)
    emails: list[ClientEmail] = []
    for row in listed:
        budget.check()
        path = f"{GMAIL_PATH}/{row['id']}"
        # Google's search also matches display names, so the real sender is checked before the email is opened.
        head = _json(GMAIL_HOST, f"{path}?format=metadata&metadataHeaders=From", token).get("payload")
        senders = [value for name, value in _rows(head.get("headers") if isinstance(head, dict) else None) if name.lower() == "from"]
        if len(senders) != 1 or not _from_client(senders[0], client):
            continue
        full = _json(GMAIL_HOST, f"{path}?format=full", token).get("payload")
        if not isinstance(full, dict):
            raise ReadFailed("answer")
        emails.append(_email(_rows(full.get("headers")), _best(list(_gmail_parts(full)))))
    return Reading(emails)


def _outlook(token: str, client: str, since: datetime) -> Reading:
    address = client.replace("'", "''")
    query = urlencode({
        "$filter": f"from/emailAddress/address eq '{address}' and receivedDateTime ge {since.astimezone(UTC):%Y-%m-%dT%H:%M:%SZ}",
        "$select": "from,subject,uniqueBody,internetMessageHeaders", "$top": MAX_EMAILS + 1})
    page = _json(GRAPH_HOST, f"{GRAPH_PATH}?{query}", token, {"Prefer": 'outlook.body-content-type="text"'})
    if "@odata.nextLink" in page:
        return Reading(complete=False)
    listed = page.get("value")
    if not isinstance(listed, list):
        raise ReadFailed("answer")
    if len(listed) > MAX_EMAILS:
        return Reading(complete=False)
    emails: list[ClientEmail] = []
    for row in listed:
        try:
            if row["from"]["emailAddress"]["address"].casefold() != client.casefold():
                continue
            body, text = row["uniqueBody"], str(row["uniqueBody"]["content"])
            headers = [*_rows(row.get("internetMessageHeaders")), ("Subject", str(row.get("subject") or ""))]
        except (KeyError, TypeError, AttributeError):
            raise ReadFailed("answer") from None
        emails.append(_email(headers, text if str(body.get("contentType")).lower() == "text" else _words(text)))
    return Reading(emails)


# ---- App passwords ---------------------------------------------------------------------------------

class _Inbox(imaplib.IMAP4_SSL):
    """Connects to the address that was checked, and still verifies the certificate against the server's name."""
    def __init__(self, host: str, address: str) -> None:
        self._address, self._name, self._tls = address, host, tls_context()
        super().__init__(host, IMAP_PORT, ssl_context=self._tls, timeout=TIMEOUT_S)

    def _create_socket(self, timeout: float | None) -> ssl.SSLSocket:
        plain = socket.create_connection((self._address, IMAP_PORT), timeout)
        try:
            return self._tls.wrap_socket(plain, server_hostname=self._name)
        except BaseException:
            plain.close()
            raise


def _leave(inbox: _Inbox) -> None:
    try:
        inbox.logout()
    except (imaplib.IMAP4.error, OSError):
        inbox.shutdown()


def _open(provider: MailboxProvider, access: PasswordAccess) -> _Inbox:
    host = IMAP_SERVERS.get(provider) or access.incoming
    if host is None:
        raise ReadFailed("no server for reading")
    try:
        inbox = _Inbox(host, public_address(host))
    except (Unreachable, imaplib.IMAP4.error, OSError):
        raise ReadFailed("connection") from None
    try:
        inbox.login(access.username, access.password)
    except imaplib.IMAP4.error as error:
        busy = isinstance(error, imaplib.IMAP4.abort) or "[UNAVAILABLE]" in str(error).upper() or "[LIMIT]" in str(error).upper()
        _leave(inbox)
        raise (ReadFailed("busy") if busy else ReadRefused("sign-in refused")) from None
    except (OSError, UnicodeError):
        inbox.shutdown()
        raise ReadFailed("connection") from None
    return inbox


def _ok(answer: tuple[str, list[Any]]) -> list[Any]:
    if answer[0] != "OK":
        raise ReadFailed("answer")
    return answer[1]


def _fetched(answer: tuple[str, list[Any]]) -> tuple[bytes, bytes]:
    for item in _ok(answer):
        if isinstance(item, tuple) and len(item) == 2:
            return item
    raise ReadFailed("answer")


def _message_text(message: EmailMessage) -> str:
    parts: list[tuple[str, str]] = []
    for part in message.walk():
        if part.is_multipart() or part.get_content_disposition() == "attachment" or part.get_content_maintype() != "text":
            continue
        data = part.get_payload(decode=True)
        parts.append((part.get_content_type(), _decode(data if isinstance(data, bytes) else b"", part.get_content_charset() or "utf-8")))
    return _best(parts)


def _inbox(provider: MailboxProvider, access: PasswordAccess, client: str, since: datetime, budget: _Budget) -> Reading:
    inbox = _open(provider, access)
    try:
        _ok(inbox.select("INBOX", readonly=True))
        # The search knows days, not times, and counts them in the server's time zone. The exact time is checked below.
        day = since.astimezone(UTC) - timedelta(days=1)
        found = _ok(inbox.uid("SEARCH", "FROM", f'"{client}"', "SINCE", f"{day:%d}-{MONTHS[day.month - 1]}-{day.year}"))
        numbers = [number for number in (found[0] or b"").split() if number.isdigit()]
        emails: list[ClientEmail] = []
        opened = 0
        for number in reversed(numbers):
            budget.check()
            head, sender = _fetched(inbox.uid("FETCH", number.decode(), "(INTERNALDATE BODY.PEEK[HEADER.FIELDS (FROM)])"))
            arrived = ARRIVED.search(head)
            if arrived is None:
                raise ReadFailed("answer")
            if datetime.strptime(arrived[1].decode().strip(), "%d-%b-%Y %H:%M:%S %z") < since:
                continue
            line = message_from_bytes(sender, policy=policy.default).get("From", "")
            if not _from_client(str(line), client):
                continue
            opened += 1
            if opened > MAX_EMAILS:
                return Reading(complete=False)
            _, raw = _fetched(inbox.uid("FETCH", number.decode(), f"(BODY.PEEK[]<0.{MAX_MESSAGE}>)"))
            message = message_from_bytes(raw, policy=policy.default)
            emails.append(_email([(name, str(value)) for name, value in message.items()], _message_text(message)))
        return Reading(emails)
    except (imaplib.IMAP4.error, OSError, ValueError, LookupError) as error:
        raise ReadFailed(type(error).__name__) from None
    finally:
        _leave(inbox)


def check_reading(provider: MailboxProvider, access: PasswordAccess) -> None:
    """Prove that the app password can open the inbox. Looks at no email."""
    inbox = _open(provider, access)
    try:
        _ok(inbox.select("INBOX", readonly=True))
    except (imaplib.IMAP4.error, OSError):
        raise ReadFailed("inbox") from None
    finally:
        _leave(inbox)


def read_client(provider: MailboxProvider, access: Access, client: str, since: datetime) -> Reading:
    """The emails this client sent since then. Raises when the check could not finish, so silence is never assumed."""
    if not valid_email(client) or not SEARCHABLE.fullmatch(client):
        raise ReadFailed("address")
    budget = _Budget()
    if isinstance(access, PasswordAccess):
        return _inbox(provider, access, client, since, budget)
    if not isinstance(access, OAuthAccess) or provider not in ("gmail", "outlook"):
        raise ReadFailed("access")
    return _gmail(access.access, client, since, budget) if provider == "gmail" else _outlook(access.access, client, since)
