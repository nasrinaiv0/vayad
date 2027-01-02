"""Connected-account email: OAuth (auth code + PKCE), safe rendering and send adapters.

Provider request and response contracts follow the published Gmail and Microsoft Graph
specifications. Live operation stays off until the provider apps and execution environment have
been approved and verified with authorized test accounts.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import re
import secrets
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from email.message import EmailMessage
from email.utils import formataddr
from typing import ClassVar, Literal, Protocol
from urllib.parse import urlencode

LIVE_PROVIDERS_VERIFIED = False

EMAIL = re.compile(r"^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$")
PHONE = re.compile(r"^\+?[0-9 ()-]{6,24}$")


def valid_email(value: str) -> bool:
    return len(value) <= 254 and bool(EMAIL.fullmatch(value))


def clean_header(value: str, limit: int = 200) -> str:
    """Reject rather than strip CR/LF so header injection never silently succeeds."""
    if "\r" in value or "\n" in value or len(value) > limit:
        raise ValueError("Unsafe header value")
    return value


# ---- Rendering --------------------------------------------------------------------------------

PLACEHOLDERS = frozenset({"client_name", "invoice_number", "amount_due", "due_date",
                          "business_name", "business_email", "business_phone", "payment_link"})
TOKEN = re.compile(r"\{\{\s*([a-z_]+)\s*\}\}")

DEFAULT_TEMPLATES: dict[str, tuple[str, str]] = {
    "send_invoice": ("Invoice {{invoice_number}} from {{business_name}}",
                     ("Hello {{client_name}},\n\nPlease find invoice {{invoice_number}} for "
                     "{{amount_due}}, due {{due_date}}.")),
    "send_reminder": ("Reminder: invoice {{invoice_number}}",
                      ("Hello {{client_name}},\n\nThis is a friendly reminder that "
                      "{{amount_due}} remains outstanding on invoice {{invoice_number}}, due "
                      "{{due_date}}.")),
    "send_due_notice": ("Invoice {{invoice_number}} is due today",
                        ("Hello {{client_name}},\n\nInvoice {{invoice_number}} for "
                        "{{amount_due}} is due today.")),
    "send_final_notice": ("Final reminder: invoice {{invoice_number}}",
                          ("Hello {{client_name}},\n\nOur records show {{amount_due}} remains "
                          "outstanding on invoice {{invoice_number}}. Please contact us if you "
                          "have questions.")),
    "send_acknowledgment": ("Payment received for invoice {{invoice_number}}",
                            ("Hello {{client_name}},\n\nThank you. We have recorded your payment "
                            "for invoice {{invoice_number}}. This message is an acknowledgment, "
                            "not an official receipt.")),
}


def validate_template(text: str) -> None:
    unknown = set(TOKEN.findall(text)) - PLACEHOLDERS
    if unknown:
        raise ValueError(f"Unknown placeholders: {', '.join(sorted(unknown))}")
    if "{{" in TOKEN.sub("", text) or len(text) > 4000:
        raise ValueError("Malformed template")


def render_text(text: str, values: dict[str, str]) -> str:
    validate_template(text)
    return TOKEN.sub(lambda m: values.get(m.group(1), ""), text)


@dataclass(frozen=True)
class Message:
    sender: str
    recipient: str
    subject: str
    text: str
    idempotency_key: str

    @property
    def digest(self) -> str:
        h = hashlib.sha256()
        for part in (self.sender, self.recipient, self.subject, self.text):
            h.update(part.encode() + b"\x1f")
        return h.hexdigest()

    def mime(self, sender_name: str) -> bytes:
        msg = EmailMessage()
        msg["From"] = formataddr((clean_header(sender_name, 80), clean_header(self.sender)))
        msg["To"] = clean_header(self.recipient)
        msg["Subject"] = clean_header(self.subject)
        msg["X-Vayad-Idempotency"] = clean_header(self.idempotency_key)
        msg.set_content(self.text)
        return bytes(msg)


def compose(*, action: str, sender: str, recipient: str, values: dict[str, str],
            include_email: bool, include_phone: bool, include_link: bool,
            idempotency_key: str) -> Message:
    if not valid_email(sender) or not valid_email(recipient):
        raise ValueError("Invalid sender or recipient")
    subject_t, body_t = DEFAULT_TEMPLATES[action]
    subject = clean_header(render_text(subject_t, values))
    lines = [render_text(body_t, values), ""]
    if include_link and values.get("payment_link", "").startswith("https://"):
        lines.append(f"View and pay securely: {values['payment_link']}")
    contact = [values["business_email"]] if include_email and values.get("business_email") else []
    if include_phone and PHONE.fullmatch(values.get("business_phone", "")):
        contact.append(values["business_phone"])
    if contact:
        lines.append("Questions? Contact " + values["business_name"] + ": " + " · ".join(contact))
    return Message(sender, recipient, subject, "\n".join(lines).strip() + "\n", idempotency_key)


# ---- Send adapters ----------------------------------------------------------------------------

@dataclass(frozen=True)
class Accepted:
    provider_message_id: str


@dataclass(frozen=True)
class Transient:
    reason: str
    retry_after_seconds: int | None = None


@dataclass(frozen=True)
class Permanent:
    reason: str
    bounce: bool = False


@dataclass(frozen=True)
class Ambiguous:
    """Timeout/connection loss after the request may have reached the provider."""
    reason: str


SendResult = Accepted | Transient | Permanent | Ambiguous
Lookup = Literal["accepted", "not_found", "unsupported"]


class EmailProvider(Protocol):
    name: str

    def send(self, message: Message, token_ref: str) -> SendResult: ...

    def lookup(self, idempotency_key: str, token_ref: str) -> tuple[Lookup, str | None]: ...


@dataclass
class FakeEmailProvider:
    """Deterministic local provider. Never touches the network."""
    name: str = "fake"
    script: list[SendResult | Literal["accept", "accept_then_timeout"]] = field(default_factory=list)
    sent: dict[str, Message] = field(default_factory=dict)
    calls: int = 0

    def send(self, message: Message, token_ref: str) -> SendResult:
        self.calls += 1
        step = self.script.pop(0) if self.script else "accept"
        if step in ("accept", "accept_then_timeout"):
            if message.idempotency_key not in self.sent:
                self.sent[message.idempotency_key] = message
            if step == "accept_then_timeout":
                return Ambiguous("timeout after provider received request")
            return Accepted("fake-" + message.idempotency_key[:16])
        assert not isinstance(step, str)
        return step

    def lookup(self, idempotency_key: str, token_ref: str) -> tuple[Lookup, str | None]:
        if idempotency_key in self.sent:
            return "accepted", "fake-" + idempotency_key[:16]
        return "not_found", None


class Transport(Protocol):
    """Provider transport must enforce TLS and never follow HTTP redirects."""

    def post(self, url: str, *, headers: dict[str, str], body: bytes) -> tuple[int, dict[str, str], bytes]: ...


Provider = Literal["gmail", "outlook"]


class MailCredentialUnavailable(RuntimeError):
    """The bound credential cannot be used and no provider request was made."""


class MailVaultUnavailable(MailCredentialUnavailable):
    """The vault read failed before any provider send could start."""


class TokenVault(Protocol):
    def access_token(self, token_ref: str, *, provider: Provider, sender: str) -> str: ...


@dataclass
class GmailAdapter:
    """Gmail users.messages.send accepts an RFC 2822 message in its base64url raw field."""
    transport: Transport
    vault: TokenVault
    name: str = "gmail"
    endpoint: ClassVar[str] = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send"

    def send(self, message: Message, token_ref: str) -> SendResult:
        if not LIVE_PROVIDERS_VERIFIED:
            return Permanent("Live Gmail sending is disabled until provider review")
        try:
            token = self.vault.access_token(token_ref, provider="gmail", sender=message.sender)
        except MailVaultUnavailable:
            return Transient("Mail vault temporarily unavailable")
        except MailCredentialUnavailable:
            return Permanent("Gmail connection requires review")
        raw = base64.urlsafe_b64encode(message.mime(message.sender)).decode().rstrip("=")
        return _http_result(self.transport, self.endpoint, token,
                            json.dumps({"raw": raw}).encode(), expected_status=200, returns_id=True)

    def lookup(self, idempotency_key: str, token_ref: str) -> tuple[Lookup, str | None]:
        return "unsupported", None  # Gmail has no send idempotency key: hold for review


@dataclass
class OutlookAdapter:
    """Graph POST /me/sendMail acknowledges acceptance with an empty 202 response."""
    transport: Transport
    vault: TokenVault
    name: str = "outlook"
    endpoint: ClassVar[str] = "https://graph.microsoft.com/v1.0/me/sendMail"

    def send(self, message: Message, token_ref: str) -> SendResult:
        if not LIVE_PROVIDERS_VERIFIED:
            return Permanent("Live Outlook sending is disabled until provider review")
        try:
            token = self.vault.access_token(token_ref, provider="outlook", sender=message.sender)
        except MailVaultUnavailable:
            return Transient("Mail vault temporarily unavailable")
        except MailCredentialUnavailable:
            return Permanent("Outlook connection requires review")
        body = json.dumps({"message": {
            "subject": message.subject, "body": {"contentType": "Text", "content": message.text},
            "toRecipients": [{"emailAddress": {"address": message.recipient}}],
            "internetMessageHeaders": [{"name": "X-Vayad-Idempotency",
                                        "value": message.idempotency_key}]},
            "saveToSentItems": True}).encode()
        return _http_result(self.transport, self.endpoint, token,
                            body, expected_status=202, returns_id=False)

    def lookup(self, idempotency_key: str, token_ref: str) -> tuple[Lookup, str | None]:
        return "unsupported", None


def gmail_receipt(payload: bytes) -> str | None:
    """Only a complete, unambiguous Gmail Message can confirm acceptance."""
    def unique(pairs: list[tuple[str, object]]) -> dict[str, object]:
        result = dict(pairs)
        if len(result) != len(pairs):
            raise ValueError("Duplicate response field")
        return result

    try:
        response = json.loads(payload.decode("utf-8"), object_pairs_hook=unique)
    except (ValueError, RecursionError):
        return None
    pid = response.get("id") if isinstance(response, dict) else None
    return pid if isinstance(pid, str) and re.fullmatch(r"[A-Za-z0-9_-]{1,64}", pid) else None


def _http_result(transport: Transport, url: str, token: str, body: bytes,
                 *, expected_status: int, returns_id: bool) -> SendResult:
    try:
        status, headers, payload = transport.post(url, headers={
            "Authorization": "Bearer " + token, "Content-Type": "application/json"}, body=body)
    except OSError:
        return Ambiguous("transport outcome unknown")
    if status == expected_status:
        if not returns_id:
            return Accepted("accepted")
        if pid := gmail_receipt(payload):
            return Accepted(pid)
        return Ambiguous("provider acknowledgement did not include a message identifier")
    if status == 429:
        retry = next((v.strip() for k, v in headers.items() if k.lower() == "retry-after"), "")
        return Transient(f"provider {status}", int(retry) if retry.isdigit() else None)
    if status == 408 or status >= 500 or 200 <= status < 400:
        return Ambiguous(f"provider response did not confirm the outcome ({status})")
    if status in (401, 403):
        return Permanent("authorization revoked or insufficient", bounce=False)
    return Permanent(f"provider rejected request ({status})")


# ---- OAuth (authorization code + PKCE, state bound to actor and workspace) --------------------

@dataclass(frozen=True)
class OAuthProviderConfig:
    name: Provider
    authorize_url: str
    token_url: str
    scopes: tuple[str, ...]
    client_id: str
    redirect_uri: str


# Delegated send access without mailbox read permission.
GMAIL_SCOPES = ("https://www.googleapis.com/auth/gmail.send", "openid", "email")
OUTLOOK_SCOPES = ("https://graph.microsoft.com/Mail.Send", "offline_access", "openid", "email")


@dataclass
class OAuthStart:
    url: str
    state: str


def oauth_authorization_url(cfg: OAuthProviderConfig, *, state: str, verifier: str) -> str:
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    params = {"response_type": "code", "client_id": cfg.client_id,
              "redirect_uri": cfg.redirect_uri, "scope": " ".join(cfg.scopes),
              "state": state, "code_challenge": challenge,
              "code_challenge_method": "S256", "prompt": "consent"}
    if cfg.name == "gmail":
        params["access_type"] = "offline"
    return cfg.authorize_url + "?" + urlencode(params)


@dataclass
class OAuthStateStore:
    """Server-side pending authorizations; one-time use, 10 minute expiry."""
    secret: bytes
    pending: dict[str, dict[str, object]] = field(default_factory=dict)

    def begin(self, cfg: OAuthProviderConfig, *, actor: str, workspace_id: str,
              now: datetime, redirect_allowlist: frozenset[str]) -> OAuthStart:
        if cfg.redirect_uri not in redirect_allowlist or not cfg.redirect_uri.startswith("https://"):
            raise ValueError("Redirect URI is not allowlisted")
        verifier = secrets.token_urlsafe(64)
        nonce = secrets.token_urlsafe(16)
        state = nonce + "." + hmac.new(self.secret, f"{nonce}|{actor}|{workspace_id}".encode(),
                                       hashlib.sha256).hexdigest()
        self.pending[state] = {"verifier": verifier, "actor": actor, "workspace": workspace_id,
                               "provider": cfg.name, "expires": now + timedelta(minutes=10)}
        return OAuthStart(oauth_authorization_url(cfg, state=state, verifier=verifier), state)

    def complete(self, state: str, *, actor: str, workspace_id: str, provider: str,
                 now: datetime) -> str:
        """Return the PKCE verifier if the callback belongs to the same actor+workspace."""
        entry = self.pending.pop(state, None)  # one-time use even on failure
        if entry is None or entry["expires"] < now:  # type: ignore[operator]
            raise PermissionError("OAuth state expired or unknown")
        nonce, _, mac = state.partition(".")
        expected = hmac.new(self.secret, f"{nonce}|{actor}|{workspace_id}".encode(),
                            hashlib.sha256).hexdigest()
        if not hmac.compare_digest(mac, expected) or entry["actor"] != actor or \
                entry["workspace"] != workspace_id or entry["provider"] != provider:
            raise PermissionError("OAuth state does not match this session")
        return str(entry["verifier"])
