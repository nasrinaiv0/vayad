"""The access to a business's own message account: sealed when it is saved, opened only to send or to check a notice."""
from __future__ import annotations

import base64
import hmac
import json
import os
import re
from dataclasses import dataclass, field
from hashlib import sha256
from typing import Annotated
from uuid import UUID

from cryptography.exceptions import InvalidTag
from pydantic import Field, TypeAdapter, ValidationError

from ..database import validate_database_url
from ..mail import MailCredentialUnavailable
from ..mail_connections import ORIGIN, credential_keys, decode_key
from ..mail_vault import FORMAT, NONCE_BYTES, MailCredentialKeys
from . import Provider, Way, providers_on, way_of
from .line import LineAccess
from .semaphore import SemaphoreAccess
from .telegram import TelegramAccess
from .twilio import TwilioAccess
from .whatsapp import WhatsAppAccess

LOGIN = re.compile(r"postgres(?:ql)?://vayad_message_login(?:\.[a-z0-9]+)?[:@]")
REPLIES_PATH = "/api/v1/message-apps/in/"
MAX_ENVELOPE_BYTES = 8192  # the database's limit

Access = TelegramAccess | WhatsAppAccess | LineAccess | SemaphoreAccess | TwilioAccess
_ACCESS: TypeAdapter[Access] = TypeAdapter(Annotated[Access, Field(discriminator="provider")])


def open_access(values: dict[str, str]) -> Access:
    """What a person typed, as the access of one service. Raises when a field can't be right."""
    return _ACCESS.validate_python(values)


@dataclass(frozen=True)
class MessageSetup:
    """The settings of this installation. `on` is empty until the switches are, and then nothing is sent or connected.

    Reading a client's page and hearing their STOP work without a switch, so that nobody loses their way out.
    """

    keys: MailCredentialKeys = field(repr=False)
    state_key: bytes = field(repr=False)
    database_url: str = field(repr=False)
    origin: str
    on: tuple[Provider, ...]

    def replies(self, account: UUID) -> str:
        return f"{self.origin}{REPLIES_PATH}{account}"

    def secret(self, account: UUID) -> str:
        """What a service shows to prove that it is calling this account. It can be worked out again, so it isn't stored."""
        return self._derived(b"message-replies:" + account.bytes)

    def page_token(self, agreement: UUID) -> str:
        """The secret in a client's link. The database only knows its fingerprint."""
        return self._derived(b"message-agreement:" + agreement.bytes)

    def _derived(self, what: bytes) -> str:
        return base64.urlsafe_b64encode(hmac.new(self.state_key, what, sha256).digest()).decode().rstrip("=")


def fingerprint(secret: str) -> bytes:
    return sha256(secret.encode()).digest()


def message_setup() -> MessageSetup | None:
    """None until every shared setting is present and valid. The switches come on top of it."""
    keys, state_key = credential_keys(), decode_key(os.getenv("VAYAD_MAIL_STATE_KEY", ""))
    url, origin = os.getenv("VAYAD_MESSAGES_DATABASE_URL", "").strip(), os.getenv("VAYAD_PUBLIC_ORIGIN", "").rstrip("/")
    if keys is None or not 32 <= len(state_key) <= 128 or not ORIGIN.fullmatch(origin) or not LOGIN.match(url):
        return None
    try:
        validate_database_url(url)
    except ValueError:
        return None
    return MessageSetup(keys, state_key, url, origin, providers_on())


def message_ways() -> list[Way]:
    """The ways a business can connect right now."""
    setup = message_setup()
    return list(dict.fromkeys(way_of(provider) for provider in setup.on)) if setup is not None else []


@dataclass(frozen=True)
class Binding:
    """What a sealed envelope belongs to. It opens for nothing else."""

    owner: UUID
    account: UUID
    provider: Provider

    def context(self, header: bytes) -> bytes:
        fields = json.dumps((str(self.owner), str(self.account), self.provider), separators=(",", ":"))
        return b"vayad-message-account:" + header + fields.encode()


def seal(keys: MailCredentialKeys, binding: Binding, access: Access) -> bytes:
    header, nonce = FORMAT + keys.active.to_bytes(2), os.urandom(NONCE_BYTES)
    envelope = header + nonce + keys.cipher(keys.active).encrypt(nonce, access.model_dump_json().encode(), binding.context(header))
    if len(envelope) > MAX_ENVELOPE_BYTES:
        raise MailCredentialUnavailable("Message access unavailable")
    return envelope


def unseal(keys: MailCredentialKeys, binding: Binding, envelope: bytes) -> Access:
    if not 32 <= len(envelope) <= MAX_ENVELOPE_BYTES or envelope[:1] != FORMAT:
        raise MailCredentialUnavailable("Message access unavailable")
    header, nonce, sealed = envelope[:3], envelope[3:3 + NONCE_BYTES], envelope[3 + NONCE_BYTES:]
    try:
        access = _ACCESS.validate_json(keys.cipher(int.from_bytes(header[1:])).decrypt(nonce, sealed, binding.context(header)))
    except InvalidTag, ValidationError:
        raise MailCredentialUnavailable("Message access unavailable") from None
    if access.provider != binding.provider:
        raise MailCredentialUnavailable("Message access unavailable")
    return access
