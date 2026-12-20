"""Encrypted Gmail/Outlook credentials bound to one approved mail connection."""
import json
import os
from collections.abc import Mapping
from dataclasses import dataclass, field
from datetime import UTC, datetime
from uuid import UUID, uuid4

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from psycopg import Connection, Error, OperationalError
from psycopg.pq import TransactionStatus
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, ValidationError

from .auth import VerifiedPrincipal
from .database import is_idle_autocommit
from .mail import (
    MailCredentialUnavailable,
    MailVaultUnavailable,
    OAuthProviderConfig,
    Provider,
    Transport,
    valid_email,
)
from .mail_tokens import (
    MailTokens,
    Opaque,
    TokenExchangeError,
    approved_mail_scopes,
    refresh_mail_tokens,
    require_mail_provider_config,
)

MAX_ENVELOPE_BYTES = 20_000
FORMAT = b"\x01"
NONCE_BYTES = 12


@dataclass(frozen=True)
class MailConnection:
    workspace: UUID
    connection: UUID
    provider: Provider
    sender: str

    def __post_init__(self) -> None:
        if not valid_email(self.sender):
            raise ValueError("Invalid mail connection sender")

    @property
    def ref(self) -> str:
        return f"vault://mail/{self.connection}"

    @property
    def binding(self) -> tuple[UUID, UUID, Provider, str]:
        return self.workspace, self.connection, self.provider, self.sender

    def aad(self, header: bytes) -> bytes:
        fields = json.dumps((str(self.workspace), str(self.connection), self.provider, self.sender),
                            separators=(",", ":"))
        return b"vayad-mail-credentials:" + header + fields.encode("ascii")


class MailCredentialPayload(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, hide_input_in_errors=True)

    access: Opaque = Field(repr=False)
    refresh: Opaque = Field(repr=False)
    expires_at: AwareDatetime
    scopes: list[str]


@dataclass(frozen=True)
class MailCredentialKeys:
    active: int
    keys: Mapping[int, bytes] = field(repr=False)

    def seal(self, connection: MailConnection, tokens: MailTokens) -> bytes:
        if tokens.provider != connection.provider:
            raise MailCredentialUnavailable("Mail credentials unavailable")
        try:
            scopes = approved_mail_scopes(tokens.provider, tokens.scopes)
            encoded = MailCredentialPayload(access=tokens.access, refresh=tokens.refresh,
                                            expires_at=tokens.expires_at, scopes=sorted(scopes))
            header = FORMAT + self.active.to_bytes(2)
            nonce = os.urandom(NONCE_BYTES)
            encrypted = self._cipher(self.active).encrypt(
                nonce, encoded.model_dump_json().encode(), connection.aad(header),
            )
        except (OverflowError, ValidationError, TokenExchangeError):
            raise MailCredentialUnavailable("Mail credentials unavailable") from None
        envelope = header + nonce + encrypted
        if len(envelope) > MAX_ENVELOPE_BYTES:
            raise MailCredentialUnavailable("Mail credentials unavailable")
        return envelope

    def open(self, connection: MailConnection, envelope: bytes) -> MailTokens:
        if not 32 <= len(envelope) <= MAX_ENVELOPE_BYTES or envelope[:1] != FORMAT:
            raise MailCredentialUnavailable("Mail credentials unavailable")
        header = envelope[:3]
        key_id = int.from_bytes(header[1:])
        try:
            payload = self._cipher(key_id).decrypt(
                envelope[3:3 + NONCE_BYTES], envelope[3 + NONCE_BYTES:], connection.aad(header),
            )
            values = MailCredentialPayload.model_validate_json(payload)
            scopes = approved_mail_scopes(connection.provider, frozenset(values.scopes))
        except (InvalidTag, ValidationError, TokenExchangeError):
            raise MailCredentialUnavailable("Mail credentials unavailable") from None
        return MailTokens(connection.provider, values.access, values.refresh, values.expires_at, scopes)

    def require_active(self) -> None:
        self._cipher(self.active)

    def _cipher(self, key_id: int) -> AESGCM:
        key = self.keys.get(key_id)
        if not 1 <= key_id <= 65_535 or not isinstance(key, bytes) or len(key) != 32:
            raise MailCredentialUnavailable("Mail credential key unavailable")
        return AESGCM(key)


def install_in_mail_transaction(
    db: Connection[tuple[object, ...]], *, principal: VerifiedPrincipal, connection: MailConnection,
    keys: MailCredentialKeys, tokens: MailTokens,
) -> bool:
    """Require finish_connection's transaction so a failed install rolls back preparation."""
    if not db.autocommit or db.info.transaction_status != TransactionStatus.INTRANS:
        raise MailCredentialUnavailable("Mail installation requires an active transaction")
    if principal.role not in ("owner", "admin") or principal.session_id is None:
        raise MailCredentialUnavailable("Mail credentials unavailable")
    try:
        if UUID(principal.workspace) != connection.workspace:
            raise MailCredentialUnavailable("Mail credentials unavailable")
        args = (connection.workspace, UUID(principal.subject), UUID(principal.session_id),
                principal.assurance, *connection.binding[1:], keys.seal(connection, tokens), tokens.expires_at)
        row = db.execute(
            "select vayad_private.install_mail_credential(%s,%s,%s,%s,%s,%s,%s,%s,%s)", args,
        ).fetchone()
    except (Error, ValueError):
        raise MailCredentialUnavailable("Mail credentials unavailable") from None
    return row == (True,)


def require_idle_connection(db: Connection[tuple[object, ...]]) -> None:
    if not is_idle_autocommit(db):
        raise MailCredentialUnavailable("Mail vault requires an idle autocommit connection")


@dataclass(frozen=True)
class PostgresMailVault:
    """The caller holds exclusive use of the checked-out connection for this vault."""
    db: Connection[tuple[object, ...]] = field(repr=False)
    connection: MailConnection
    keys: MailCredentialKeys = field(repr=False)

    def access_token(self, token_ref: str, *, provider: Provider, sender: str) -> str:
        if (token_ref, provider, sender) != (self.connection.ref, self.connection.provider, self.connection.sender):
            raise MailCredentialUnavailable("Mail credentials unavailable")
        row = self._query("select vayad_private.read_mail_credential(%s,%s,%s,%s)", self.connection.binding)
        tokens = self._open_row(row)
        if tokens.expires_at <= datetime.now(UTC):
            raise MailCredentialUnavailable("Mail credentials expired")
        return tokens.access

    def refresh(self, cfg: OAuthProviderConfig, transport: Transport, *, client_secret: str) -> bool:
        """Commit an exclusive claim before one provider call and store the response atomically."""
        if cfg.name != self.connection.provider:
            raise MailCredentialUnavailable("Mail credentials unavailable")
        require_mail_provider_config(cfg, client_secret=client_secret)
        self.keys.require_active()
        claim_id = uuid4()
        args = (*self.connection.binding, claim_id)
        row = self._query("select vayad_private.claim_mail_refresh(%s,%s,%s,%s,%s)", args)
        if row == (None,):
            return False
        tokens = self._open_row(row)
        # Failures leave a durable claim. A reconnect can recover without replaying a grant.
        replacement = refresh_mail_tokens(cfg, transport, client_secret=client_secret,
                                          previous=tokens, now=datetime.now(UTC))
        envelope = self.keys.seal(self.connection, replacement)
        if self._query("select vayad_private.finish_mail_refresh(%s,%s,%s,%s,%s,%s,%s)",
                       (*args, envelope, replacement.expires_at)) != (True,):
            raise MailCredentialUnavailable("Mail credentials unavailable")
        return True

    def _open_row(self, row: tuple[object, ...] | None) -> MailTokens:
        if row is None or len(row) != 1 or not isinstance(row[0], bytes):
            raise MailCredentialUnavailable("Mail credentials unavailable")
        return self.keys.open(self.connection, row[0])

    def _query(self, statement: str, args: tuple[object, ...]) -> tuple[object, ...] | None:
        require_idle_connection(self.db)
        try:
            with self.db.transaction():
                self.db.execute("set local role vayad_mail_delivery")
                self.db.execute("set local statement_timeout = '5s'")
                return self.db.execute(statement, args).fetchone()
        except OperationalError:
            raise MailVaultUnavailable("Mail vault temporarily unavailable") from None
        except Error:
            raise MailCredentialUnavailable("Mail credentials unavailable") from None
