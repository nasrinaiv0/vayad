"""Seal the access for one of a person's own mailboxes. Only the server holds the key."""
import json
import os
from dataclasses import dataclass
from typing import Annotated, Literal
from uuid import UUID

from cryptography.exceptions import InvalidTag
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, TypeAdapter, ValidationError

from .mail import MailCredentialUnavailable
from .mail_tokens import Opaque
from .mail_vault import FORMAT, MAX_ENVELOPE_BYTES, NONCE_BYTES, MailCredentialKeys

MailboxProvider = Literal["gmail", "outlook", "yahoo", "icloud", "other"]


@dataclass(frozen=True)
class MailboxBinding:
    """What a sealed envelope belongs to. It opens for nothing else."""
    owner: UUID
    mailbox: UUID
    provider: MailboxProvider
    address: str

    def context(self, header: bytes) -> bytes:
        fields = json.dumps((str(self.owner), str(self.mailbox), self.provider, self.address), separators=(",", ":"))
        return b"vayad-personal-mailbox:" + header + fields.encode()


class _Access(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, frozen=True, hide_input_in_errors=True)


class OAuthAccess(_Access):
    kind: Literal["oauth"] = "oauth"
    access: Opaque = Field(repr=False)
    refresh: Opaque = Field(repr=False)
    expires_at: AwareDatetime
    scopes: list[str]


class PasswordAccess(_Access):
    kind: Literal["password"] = "password"
    host: str
    port: int
    username: str
    password: str = Field(repr=False)
    incoming: str | None = None  # the server for reading, only where the person gave one


Access = OAuthAccess | PasswordAccess
_ACCESS: TypeAdapter[Access] = TypeAdapter(Annotated[Access, Field(discriminator="kind")])


def seal(keys: MailCredentialKeys, box: MailboxBinding, access: Access) -> bytes:
    header = FORMAT + keys.active.to_bytes(2)
    nonce = os.urandom(NONCE_BYTES)
    envelope = header + nonce + keys.cipher(keys.active).encrypt(nonce, access.model_dump_json().encode(), box.context(header))
    if len(envelope) > MAX_ENVELOPE_BYTES:
        raise MailCredentialUnavailable("Mail credentials unavailable")
    return envelope


def unseal(keys: MailCredentialKeys, box: MailboxBinding, envelope: bytes) -> Access:
    if not 32 <= len(envelope) <= MAX_ENVELOPE_BYTES or envelope[:1] != FORMAT:
        raise MailCredentialUnavailable("Mail credentials unavailable")
    header, nonce, sealed = envelope[:3], envelope[3:3 + NONCE_BYTES], envelope[3 + NONCE_BYTES:]
    try:
        return _ACCESS.validate_json(keys.cipher(int.from_bytes(header[1:])).decrypt(nonce, sealed, box.context(header)))
    except (InvalidTag, ValidationError):
        raise MailCredentialUnavailable("Mail credentials unavailable") from None
