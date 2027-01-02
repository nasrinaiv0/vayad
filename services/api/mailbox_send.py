"""Send one confirmed email from a person's own mailbox, at most once.

Mail providers cannot recognize a repeated message, so each email is claimed in the database first. A result that
is not certain keeps its claim, and the person is asked to look before sending again.
"""
import base64
import json
from collections.abc import Callable
from contextlib import closing
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from email.headerregistry import Address
from email.message import EmailMessage
from email.policy import SMTP
from email.utils import format_datetime
from enum import Enum
from http.client import HTTPException as HTTPTransportError
from http.client import HTTPSConnection
from ssl import create_default_context
from uuid import UUID

from fastapi import HTTPException

from .mail import MailCredentialUnavailable, OutlookAdapter, Transport, gmail_receipt
from .mail_tokens import (
    AuthorizationEnded,
    MailTokens,
    TokenExchangeError,
    can_read,
    refresh_mail_tokens,
    with_reading,
)
from .mailbox_smtp import SignInRefused, Unreachable, deliver
from .mailbox_store import MailboxSetup, Person, StoredMailbox, log, mailbox_database
from .mailbox_vault import Access, MailboxBinding, MailboxProvider, OAuthAccess, PasswordAccess
from .provider_http import ProviderHttpTransport

GMAIL_HOST, GMAIL_PATH = "gmail.googleapis.com", "/upload/gmail/v1/users/me/messages/send?uploadType=media"
GRAPH_HOST, GRAPH_PATH = "graph.microsoft.com", "/v1.0/me/sendMail"
GMAIL_URL, GRAPH_URL = f"https://{GMAIL_HOST}{GMAIL_PATH}", OutlookAdapter.endpoint
ENDPOINTS = {GMAIL_URL: (GMAIL_HOST, GMAIL_PATH), GRAPH_URL: (GRAPH_HOST, GRAPH_PATH)}
GRAPH_LIMIT = 3_900_000  # Microsoft refuses requests over about 4 MB
RECEIPT_LIMIT = 65_536
TIMEOUT_S = 15.0
EARLY = timedelta(minutes=2)  # renew before the access can run out during a send


def message_id(digest: bytes, address: str) -> str:
    return f"<{digest.hex()[:40]}@{address.rpartition('@')[2]}>"


@dataclass(frozen=True)
class OutgoingMail:
    sender: str
    address: str
    to: str
    subject: str
    html: str
    text: str
    attachments: list[dict[str, str]]  # filename, content (base64), content_type and, for a page, content_id
    answers: str | None = None  # for a reminder: the message ID of the email it follows

    def mime(self, digest: bytes) -> bytes:
        # Plain ASCII with CRLF lines, so no server on the way has to rewrite it.
        message = EmailMessage(policy=SMTP.clone(cte_type="7bit"))
        message["From"] = Address(self.sender, addr_spec=self.address)
        message["To"] = Address(addr_spec=self.to)
        message["Subject"] = self.subject
        message["Date"] = format_datetime(datetime.now(UTC))
        message["Message-ID"] = message_id(digest, self.address)
        if self.answers is not None:
            message["In-Reply-To"] = message["References"] = self.answers
            message["Auto-Submitted"] = "auto-generated"
        message.set_content(self.text)
        message.add_alternative(self.html, subtype="html")
        html = message.get_body(("html",))
        assert isinstance(html, EmailMessage)
        for file in self.attachments:
            main, _, sub = file["content_type"].partition("/")
            data = base64.b64decode(file["content"])
            if "content_id" in file:
                html.add_related(data, main, sub, cid=f"<{file['content_id']}>", disposition="inline", filename=file["filename"])
        for file in self.attachments:
            if "content_id" not in file:
                main, _, sub = file["content_type"].partition("/")
                message.add_attachment(base64.b64decode(file["content"]), main, sub, filename=file["filename"])
        return message.as_bytes()

    def graph(self) -> bytes:
        return json.dumps({"message": {
            "subject": self.subject, "body": {"contentType": "HTML", "content": self.html},
            "toRecipients": [{"emailAddress": {"address": self.to}}],
            "attachments": [{
                "@odata.type": "#microsoft.graph.fileAttachment", "name": file["filename"], "contentType": file["content_type"],
                "contentBytes": file["content"], "isInline": "content_id" in file,
                **({"contentId": file["content_id"]} if "content_id" in file else {}),
            } for file in self.attachments],
        }, "saveToSentItems": True}).encode()


def _post(url: str, body: bytes, headers: dict[str, str]) -> int:
    """One HTTPS request to a fixed address. Check Gmail’s receipt in memory and discard it."""
    if url not in ENDPOINTS:
        raise ValueError("Not a mail provider address")
    host, path = ENDPOINTS[url]
    with closing(HTTPSConnection(host, timeout=TIMEOUT_S, context=create_default_context())) as connection:
        try:
            connection.connect()
        except OSError:
            raise Unreachable("connection") from None
        connection.request("POST", path, body=body, headers=headers)
        with connection.getresponse() as response:
            if url == GMAIL_URL and response.status == 200:
                declared = response.length
                receipt = response.read(RECEIPT_LIMIT + 1)
                if (len(receipt) > RECEIPT_LIMIT or (declared is not None and declared != len(receipt))
                        or gmail_receipt(receipt) is None):
                    raise HTTPTransportError("Gmail acknowledgement unknown")
            return response.status


post: Callable[[str, bytes, dict[str, str]], int] = _post
token_transport: Transport = ProviderHttpTransport()


class Result(Enum):
    ACCEPTED = 200, ""
    UNKNOWN = 502, ("We couldn't confirm that the email was sent. Check your Sent folder, or ask your client, "
                    "before you send it again.")
    REPEATED = 502, ("This email may already have been sent. Check your Sent folder, or ask your client, "
                     "before you send it again.")
    RECONNECT = 409, "Connect {address} again in Settings. Nothing was sent."
    BAD_RECIPIENT = 422, "The mailbox couldn’t find the client’s address. Nothing was sent."
    REFUSED = 422, "Your mailbox didn't accept this message. Check the client's address. Nothing was sent."
    TOO_LARGE = 413, ("This invoice is too large to send from Outlook. Nothing was sent. Use a lighter background "
                      "or another mailbox.")
    UNAVAILABLE = 503, "Your mailbox can't send right now. Nothing was sent. Try again later."

    def error(self, address: str) -> HTTPException:
        status, words = self.value
        return HTTPException(status, words.format(address=address))


def _http_result(url: str, token: str, body: bytes, kind: str, success: int) -> Result:
    try:
        status = post(url, body, {"Authorization": f"Bearer {token}", "Content-Type": kind, "Accept": "application/json",
                                  "User-Agent": "vayad-api"})
    except Unreachable:
        return Result.UNAVAILABLE
    except (OSError, HTTPTransportError) as error:
        log.warning("mailbox result unknown (%s)", type(error).__name__)
        return Result.UNKNOWN
    if status == success:
        return Result.ACCEPTED
    log.warning("mailbox answered HTTP %d", status)
    if status < 400 or status == 408 or status >= 500:
        return Result.UNKNOWN
    return {400: Result.REFUSED, 401: Result.RECONNECT, 413: Result.TOO_LARGE, 422: Result.REFUSED}.get(status, Result.UNAVAILABLE)


def _smtp_result(access: PasswordAccess, mail: OutgoingMail, digest: bytes) -> Result:
    try:
        outcome = deliver(access, mail.address, mail.to, mail.mime(digest))
    except SignInRefused:
        return Result.RECONNECT
    except Unreachable:
        return Result.UNAVAILABLE
    return {"accepted": Result.ACCEPTED, "refused": Result.REFUSED, "unknown": Result.UNKNOWN,
            "later": Result.UNAVAILABLE, "bad_recipient": Result.BAD_RECIPIENT}[outcome]


def _renew(setup: MailboxSetup, box: MailboxBinding, access: OAuthAccess, now: datetime) -> OAuthAccess:
    provider = box.provider
    if provider not in ("gmail", "outlook") or provider not in setup.clients:
        raise TokenExchangeError("Mail provider configuration is unavailable")
    cfg, secret = setup.clients[provider]
    previous = MailTokens(provider, access.access, access.refresh, access.expires_at, frozenset(access.scopes))
    cfg = with_reading(cfg) if can_read(access.scopes) else cfg
    tokens = refresh_mail_tokens(cfg, token_transport, client_secret=secret, previous=previous, now=now)
    return OAuthAccess(access=tokens.access, refresh=tokens.refresh, expires_at=tokens.expires_at, scopes=sorted(tokens.scopes))


def usable(setup: MailboxSetup, box: MailboxBinding, access: Access, keep: Callable[[Access], bool]) -> Access | Result:
    """Access that lasts long enough, renewed and stored first when needed. Otherwise the reason why not."""
    now = datetime.now(UTC)
    if isinstance(access, PasswordAccess) or access.expires_at > now + EARLY:
        return access
    try:
        access = _renew(setup, box, access, now)
    except AuthorizationEnded:
        return Result.RECONNECT
    except TokenExchangeError as error:
        log.warning("mailbox access was not renewed (%s)", error)
        return Result.UNAVAILABLE
    return access if keep(access) else Result.UNAVAILABLE


def dispatch(provider: MailboxProvider, access: Access, mail: OutgoingMail, digest: bytes) -> Result:
    """Hand the message over once. Call it only after the message was claimed."""
    if isinstance(access, PasswordAccess):
        return _smtp_result(access, mail, digest)
    outlook = mail.graph() if provider == "outlook" else None
    if outlook is not None and len(outlook) > GRAPH_LIMIT:
        return Result.TOO_LARGE
    if outlook is not None:
        return _http_result(GRAPH_URL, access.access, outlook, "application/json", 202)
    return _http_result(GMAIL_URL, access.access, mail.mime(digest), "message/rfc822", 200)


def _deliver(setup: MailboxSetup, who: Person, stored: StoredMailbox, access: Access, mail: OutgoingMail, digest: bytes) -> Result:
    def keep(renewed: Access) -> bool:
        with mailbox_database(setup, who) as store:
            return store.renew(stored, renewed)

    ready = usable(setup, stored.box, access, keep)
    return ready if isinstance(ready, Result) else dispatch(stored.box.provider, ready, mail, digest)


def open_mailbox(setup: MailboxSetup, who: Person, mailbox: UUID) -> StoredMailbox:
    with mailbox_database(setup, who) as store:
        stored = store.read(mailbox)
    if stored is None:
        raise HTTPException(404, "That mailbox is no longer connected. Choose another one.")
    if stored.refused:
        raise Result.RECONNECT.error(stored.box.address)
    return stored


def send_once(setup: MailboxSetup, who: Person, stored: StoredMailbox, mail: OutgoingMail, digest: bytes) -> None:
    """Return only when the mailbox took the message, now or on an earlier try of the same email."""
    address = stored.box.address
    access: Access | None = None
    with mailbox_database(setup, who) as store:
        earlier = store.claim(digest, mail.to, by_vayad=False)
        if earlier == "new":
            try:
                access = store.open(stored)
            except MailCredentialUnavailable:
                log.warning("mailbox access could not be opened")
    if earlier == "accepted":
        return
    if earlier != "new":
        raise Result.REPEATED.error(address)
    # A failure to renew in the database is not a send, so its claim is released like any other.
    try:
        result = Result.RECONNECT if access is None else _deliver(setup, who, stored, access, mail, digest)
    except HTTPException:
        result = Result.UNAVAILABLE
    if result is not Result.UNKNOWN:
        try:
            with mailbox_database(setup, who) as store:
                store.settle(digest, accepted=result is Result.ACCEPTED)
                if result is Result.RECONNECT:
                    store.flag(stored.box.mailbox)
        except HTTPException:
            log.warning("mailbox result was not stored (%s)", result.name)
    if result is not Result.ACCEPTED:
        raise result.error(address)
    log.info("mailbox accepted an invoice email")
