"""A person's own mailboxes in the database. The database checks the live session on every call."""
import os
import re
from collections.abc import Iterator, Mapping
from contextlib import contextmanager
from dataclasses import dataclass, field
from logging import getLogger
from typing import Annotated, Any, NamedTuple
from uuid import UUID

import psycopg
from fastapi import HTTPException
from psycopg.errors import InsufficientPrivilege, ProgramLimitExceeded
from pydantic import AwareDatetime, Field, TypeAdapter

from .auth import Identity
from .database import DATABASE_CA, validate_database_url
from .domain import StrictModel
from .mail import OAuthProviderConfig, Provider
from .mail_connections import ORIGIN, credential_keys, decode_key, oauth_clients
from .mail_vault import MailCredentialKeys
from .mailbox_vault import Access, MailboxBinding, MailboxProvider, seal, unseal

log = getLogger("vayad.mailboxes")

LOGIN = "vayad_mailbox_login"
POOLED_LOGIN = re.compile(rf"postgres(?:ql)?://{LOGIN}(?:\.[a-z0-9]+)?[:@]")
OFF = "Connecting a mailbox isn't available yet."


@dataclass(frozen=True)
class MailboxSetup:
    database_url: str = field(repr=False)
    state_key: bytes = field(repr=False)
    keys: MailCredentialKeys = field(repr=False)
    clients: Mapping[Provider, tuple[OAuthProviderConfig, str]] = field(repr=False)


def mailbox_setup() -> MailboxSetup | None:
    """None, and so off, until every shared setting is present and valid."""
    url = os.getenv("VAYAD_MAILBOX_DATABASE_URL", "").strip()
    origin = os.getenv("VAYAD_PUBLIC_ORIGIN", "").rstrip("/")
    state_key, keys = decode_key(os.getenv("VAYAD_MAIL_STATE_KEY", "")), credential_keys()
    if os.getenv("VAYAD_MAILBOXES_ENABLED") != "1" or not POOLED_LOGIN.match(url):
        return None
    try:
        validate_database_url(url)
    except ValueError:
        return None
    if not ORIGIN.fullmatch(origin) or not 32 <= len(state_key) <= 128 or keys is None:
        return None
    return MailboxSetup(url, state_key, keys, oauth_clients(origin))


def require_setup() -> MailboxSetup:
    setup = mailbox_setup()
    if setup is None:
        raise HTTPException(503, OFF)
    return setup


class MailboxView(StrictModel):
    id: Annotated[UUID, Field(strict=False)]
    provider: MailboxProvider
    address: Annotated[str, Field(max_length=254)]
    ready: bool = Field(description="False when the provider refused this access. The person has to connect it again.")
    connected_at: Annotated[AwareDatetime, Field(strict=False)]
    reads_version: str | None = Field(default=None, description="The follow-up page the person accepted for this mailbox, if any.")


_VIEWS = TypeAdapter(list[MailboxView])


class Person(NamedTuple):
    owner: UUID
    session: UUID
    assurance: str


def person(user: Identity, *, premium: bool) -> Person:
    if user is None:
        raise HTTPException(401, "Verified session required", headers={"WWW-Authenticate": "Bearer"})
    if user.workspace != f"personal:{user.subject}" or user.session_id is None or user.assurance not in ("aal1", "aal2"):
        raise HTTPException(403, "Use a mailbox from your personal workspace")
    if premium and not user.premium:
        raise HTTPException(403, "Active premium subscription required")
    return Person(UUID(user.subject), UUID(user.session_id), user.assurance)


@dataclass(frozen=True)
class StoredMailbox:
    box: MailboxBinding
    envelope: bytes = field(repr=False)
    refused: bool


class MailboxStore:
    """One short transaction. Keep network calls to mail providers outside it."""
    def __init__(self, db: psycopg.Connection[tuple[object, ...]], who: Person, setup: MailboxSetup) -> None:
        self._db, self._who, self._setup = db, who, setup

    def call(self, sql: str, *args: object) -> Any:
        row = self._db.execute(sql, (*self._who, *args)).fetchone()
        if row is None:
            raise psycopg.DatabaseError("Missing mailbox answer")
        return row[0]

    def begin_oauth(self, provider: Provider, digest: bytes) -> None:
        self.call("select vayad_private.begin_mailbox_oauth(%s,%s,%s,%s,%s)", provider, digest)

    def finish_oauth(self, provider: Provider, digest: bytes) -> bool:
        return self.call("select vayad_private.complete_mailbox_oauth(%s,%s,%s,%s,%s)", provider, digest) is True

    def may_try(self) -> bool:
        return self.call("select vayad_private.begin_mailbox_check(%s,%s,%s)") is True

    def save(self, mailbox: UUID, provider: MailboxProvider, address: str, access: Access) -> MailboxView:
        envelope = seal(self._setup.keys, MailboxBinding(self._who.owner, mailbox, provider, address), access)
        return MailboxView.model_validate(
            self.call("select vayad_private.save_mailbox(%s,%s,%s,%s,%s,%s,%s)", mailbox, provider, address, envelope))

    def all(self) -> list[MailboxView]:
        return _VIEWS.validate_python(self.call("select vayad_private.list_mailboxes(%s,%s,%s)"))

    def read(self, mailbox: UUID) -> StoredMailbox | None:
        row = self._db.execute("select provider, address, credential, refused from vayad_private.read_mailbox(%s,%s,%s,%s)",
                               (*self._who, mailbox)).fetchone()
        if row is None:
            return None
        provider, address, envelope, refused = row
        view = MailboxView.model_validate({"id": mailbox, "provider": provider, "address": address, "ready": refused is not True,
                                           "connected_at": "2000-01-01T00:00:00Z"})
        if not isinstance(envelope, bytes):
            raise psycopg.DatabaseError("Missing mailbox access")
        return StoredMailbox(MailboxBinding(self._who.owner, mailbox, view.provider, view.address), envelope, not view.ready)

    def renew(self, stored: StoredMailbox, access: Access) -> bool:
        """Another request may have renewed it first. Then this copy is only used once."""
        return self.call("select vayad_private.refresh_mailbox(%s,%s,%s,%s,%s,%s)", stored.box.mailbox, stored.envelope,
                         seal(self._setup.keys, stored.box, access)) is True

    def open(self, stored: StoredMailbox) -> Access:
        return unseal(self._setup.keys, stored.box, stored.envelope)

    def ask_reading(self, digest: bytes, version: str) -> None:
        self.call("select vayad_private.ask_mailbox_reading(%s,%s,%s,%s,%s)", digest, version)

    def asked_reading(self, digest: bytes) -> str | None:
        asked = self.call("select vayad_private.asked_mailbox_reading(%s,%s,%s,%s)", digest)
        return asked if isinstance(asked, str) else None

    def accept_reading(self, mailbox: UUID, version: str) -> MailboxView | None:
        saved = self.call("select vayad_private.accept_mailbox_reading(%s,%s,%s,%s,%s)", mailbox, version)
        return None if saved is None else MailboxView.model_validate(saved)

    def flag(self, mailbox: UUID) -> None:
        self._db.execute("select vayad_private.flag_mailbox(%s,%s,%s,%s)", (*self._who, mailbox))

    def remove(self, mailbox: UUID) -> bool:
        return self.call("select vayad_private.remove_mailbox(%s,%s,%s,%s)", mailbox) is True

    def held_elsewhere(self, address: str) -> bool:
        """Whether another account or a business still uses this Google mailbox. Ask after removing it here."""
        return self.call("select vayad_private.mailbox_held_elsewhere(%s,%s,%s,%s)", address) is not False

    def claim(self, digest: bytes) -> str:
        return str(self.call("select vayad_private.claim_mailbox_send(%s,%s,%s,%s)", digest))

    def settle(self, digest: bytes, *, accepted: bool) -> None:
        self._db.execute("select vayad_private.finish_mailbox_send(%s,%s,%s,%s,%s)", (*self._who, digest, accepted))


@contextmanager
def mailbox_database(setup: MailboxSetup, who: Person) -> Iterator[MailboxStore]:
    try:
        with psycopg.connect(setup.database_url, sslmode="verify-full", sslrootcert=DATABASE_CA, gssencmode="disable",
                             connect_timeout=5, prepare_threshold=None, application_name="vayad-mailboxes") as db:
            if db.execute("select session_user = %s", (LOGIN,)).fetchone() != (True,):
                raise psycopg.DatabaseError("Dedicated mailbox login required")
            db.execute("set local statement_timeout = '5s'")
            db.execute("set local lock_timeout = '2s'")
            db.execute("set local role vayad_mailbox_api")
            yield MailboxStore(db, who, setup)
    except InsufficientPrivilege:
        raise HTTPException(403, "Sign in again to use your mailboxes.") from None
    except ProgramLimitExceeded:
        raise HTTPException(409, "You can connect up to ten mailboxes. Disconnect one first.") from None
    except (psycopg.Error, OSError) as error:
        log.warning("mailbox storage failed (%s)", type(error).__name__)
        raise HTTPException(503, "Your mailboxes are unavailable right now. Try again in a moment.") from None
