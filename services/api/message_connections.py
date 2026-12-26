"""A business's own Telegram bot, WhatsApp number, LINE account or SMS sender: connect it, see it, forget it.

Each one is checked with a question that changes nothing before it is saved. Its access is sealed, never shown again,
and gone with one tap. Nothing is sent to a client here.
"""
from __future__ import annotations

import logging
from collections.abc import Mapping
from typing import Annotated, Any, Literal, get_args
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException
from pydantic import (
    AwareDatetime,
    Field,
    SecretStr,
    StringConstraints,
    TypeAdapter,
    ValidationError,
)

from .auth import VerifiedPrincipal, require_subscription
from .channels import Provider, Way, line, semaphore, telegram, twilio, way_of, whatsapp, wire
from .channels.accounts import (
    REPLIES_PATH,
    Access,
    Binding,
    MessageSetup,
    message_setup,
    open_access,
    seal,
    unseal,
)
from .channels.wire import Account, NoAnswer, Refused
from .channels.words import TEMPLATE, TEMPLATE_NAME
from .client_profiles import Database, _one
from .domain import ApiErrorDetail, StrictModel
from .draft_persistence import _actor
from .mail import MailCredentialUnavailable
from .personal_drafts import PersonalOwner, storage

log = logging.getLogger("vayad.messages")
PATH = "/api/v1/message-apps"
OFF = "Not available yet."
ERRORS: dict[int | str, dict[str, Any]] = {
    401: {"model": ApiErrorDetail, "description": "A verified bearer session is required"},
    403: {"model": ApiErrorDetail, "description": "An active personal plan and required MFA are required"},
    404: {"model": ApiErrorDetail, "description": "The client or plan is not in the active account"},
    409: {"model": ApiErrorDetail, "description": "Something has to happen first, or changed since the page was shown"},
    422: {"model": ApiErrorDetail, "description": "The service doesn't accept what was typed"},
    429: {"model": ApiErrorDetail, "description": "Too many tries in an hour"},
    503: {"model": ApiErrorDetail, "description": "This way is switched off or storage is unavailable"},
}
router = APIRouter(prefix=PATH, responses=ERRORS)
Subscribed = [Depends(require_subscription)]

CHECK: dict[str, str] = {
    "telegram.token": "Copy the whole token from BotFather. It looks like 123456789:ABC and more.",
    "whatsapp.token": "Copy the whole access token from your app at Meta.",
    "whatsapp.app_secret": "Copy the app secret from your app’s basic settings at Meta. It has 32 letters and numbers.",
    "whatsapp.phone_id": "Copy the phone number ID from your app at Meta. It is a long number, not your phone number.",
    "whatsapp.template": "Write the template’s name the way WhatsApp Manager shows it, in small letters.",
    "whatsapp.language": "Write the template’s language code, such as en or en_US.",
    "line.token": "Copy the whole channel access token from LINE Developers.",
    "line.secret": "Copy the channel secret from LINE Developers. It has 32 letters and numbers.",
    "semaphore.key": "Copy the API key from your Semaphore account.",
    "semaphore.sender": "Write your approved sender name. It has up to 11 letters and numbers.",
    "twilio.account": "Copy the account SID from your Twilio console. It starts with AC.",
    "twilio.token": "Copy the auth token from your Twilio console. It has 32 letters and numbers.",
    "twilio.sender": "Write your Twilio number with its country code, such as +1, or your sender name.",
}


class NewAccount(StrictModel):
    provider: Provider
    fields: Annotated[dict[Annotated[str, StringConstraints(pattern=r"^[a-z_]{1,20}$")], SecretStr], Field(max_length=6)] = Field(
        description="What the service gave the business, such as a token. It is checked, sealed and never returned.")


class SavedAccount(StrictModel):
    """One account from the database, whose ID and dates arrive as text."""

    id: UUID
    channel: Way
    provider: Provider
    name: str
    address: str
    details: dict[str, str]
    refused: bool
    waiting: bool
    connected_at: AwareDatetime


class ConnectedAccount(StrictModel):
    way: Way
    provider: Provider
    name: str = Field(description="What a client sees: the bot, business or sender name.")
    address: str
    details: dict[str, str]
    state: Literal["ready", "waiting", "reconnect"] = Field(
        description="waiting: the service hasn't reached Vayad yet, so a client's STOP could get lost and nothing is sent.")
    connected_at: AwareDatetime
    replies_url: str | None = Field(description="Where the service has to send what clients write. The person pastes it there.")
    verify_code: str | None = Field(description="WhatsApp asks for this code once, next to the address.")


class MessageWay(StrictModel):
    way: Way
    providers: list[Provider] = Field(description="The services that can be connected. Empty while this way is switched off.")
    account: ConnectedAccount | None


class MessageApps(StrictModel):
    available: bool
    ways: list[MessageWay]
    template_name: str
    template_text: str = Field(description="The text a business has WhatsApp approve once. Vayad fills in the five places.")


_ACCOUNTS = TypeAdapter(list[SavedAccount])


def ready_setup(provider: Provider) -> MessageSetup:
    setup = message_setup()
    if setup is None or provider not in setup.on:
        raise HTTPException(503, OFF)
    return setup


def saved_accounts(db: Database, actor: VerifiedPrincipal) -> list[SavedAccount]:
    return _ACCOUNTS.validate_python(_one(db, "select vayad_private.list_message_accounts(%s, %s, %s)", _actor(actor)), strict=False)


def _shown(account: SavedAccount, setup: MessageSetup | None) -> ConnectedAccount:
    pasted = setup is not None and account.provider in ("whatsapp", "line", "twilio")
    return ConnectedAccount(
        way=account.channel, provider=account.provider, name=account.name, address=account.address, details=account.details,
        state="reconnect" if account.refused else "waiting" if account.waiting else "ready", connected_at=account.connected_at,
        replies_url=setup.replies(account.id) if setup is not None and pasted else None,
        verify_code=setup.secret(account.id) if setup is not None and account.provider == "whatsapp" else None)


def message_apps(db: Database, actor: VerifiedPrincipal, setup: MessageSetup | None) -> MessageApps:
    saved = {account.channel: account for account in saved_accounts(db, actor)}
    on = setup.on if setup is not None else ()
    return MessageApps(available=bool(on), template_name=TEMPLATE_NAME, template_text=TEMPLATE, ways=[
        MessageWay(way=way, providers=[provider for provider in on if way_of(provider) == way],
                   account=_shown(saved[way], setup) if way in saved else None) for way in get_args(Way)])


def _typed(new: NewAccount) -> Access:
    values = {name: value.get_secret_value().strip() for name, value in new.fields.items()}
    if new.provider == "whatsapp":
        values = {"template": TEMPLATE_NAME, "language": "en"} | {name: value for name, value in values.items() if value}
    try:
        return open_access({**values, "provider": new.provider})
    except ValidationError as error:
        # The first field that is wrong. What was typed never leaves this function.
        name = next((str(part) for part in reversed(error.errors(include_input=False)[0]["loc"]) if f"{new.provider}.{part}" in CHECK), "")
        raise HTTPException(422, CHECK.get(f"{new.provider}.{name}", "Check what you copied and try again.")) from None


def _who(access: Access, ours: str) -> Account:
    match access:
        case telegram.TelegramAccess():
            return telegram.check(wire.https, access, ours)
        case whatsapp.WhatsAppAccess():
            return whatsapp.check(wire.https, access)
        case line.LineAccess():
            return line.check(wire.https, access)
        case semaphore.SemaphoreAccess():
            return semaphore.check(wire.https, access)
        case twilio.TwilioAccess():
            return twilio.check(wire.https, access)


def _leave(setup: MessageSetup, owner: UUID, row: tuple[UUID, Provider, bytes] | None) -> None:
    """Asks Telegram to stop calling Vayad. When that fails nothing is lost: the address answers nobody any more."""
    if row is None or row[1] != "telegram" or "telegram" not in setup.on:
        return
    try:
        access = unseal(setup.keys, Binding(owner, row[0], row[1]), bytes(row[2]))
        if isinstance(access, telegram.TelegramAccess):
            telegram.leave(wire.https, access)
    except MailCredentialUnavailable, NoAnswer:
        log.info("telegram kept a forgotten address")


def _forget(db: Database, actor: VerifiedPrincipal, way: Way) -> tuple[UUID, Provider, bytes] | None:
    row = db.execute("select id, provider, credential from vayad_private.forget_message_account(%s, %s, %s, %s)", (*_actor(actor), way)).fetchone()
    return TypeAdapter(tuple[UUID, Provider, bytes]).validate_python(row) if row is not None else None


@router.get("", operation_id="listMessageApps")
def read(actor: PersonalOwner) -> MessageApps:
    """Which ways are switched on, and what this account connected."""
    with storage() as db:
        return message_apps(db, actor, message_setup())


@router.post("", operation_id="connectMessageApp", dependencies=Subscribed)
def connect(new: NewAccount, actor: PersonalOwner) -> MessageApps:
    """Checks the account at the service first. Connecting another account for the same way replaces the first one."""
    setup, access, way = ready_setup(new.provider), _typed(new), way_of(new.provider)
    owner = UUID(actor.subject)
    with storage() as db:
        if not _one(db, "select vayad_private.begin_message_check(%s, %s, %s)", _actor(actor)):
            raise HTTPException(429, "That was a lot of tries. Try again in an hour.")
        before = next((account for account in saved_accounts(db, actor) if account.channel == way), None)
    # No connection to the database is open while a service answers.
    try:
        found = _who(access, setup.origin + REPLIES_PATH)
        same = before is not None and before.provider == new.provider and before.address == found.address
        account = before.id if before is not None and same else uuid4()
        if isinstance(access, telegram.TelegramAccess):
            telegram.listen(wire.https, access, setup.replies(account), setup.secret(account))
    except Refused as why:
        raise HTTPException(422, str(why)) from None
    sealed = seal(setup.keys, Binding(owner, account, new.provider), access)
    # The person enters Vayad's address at the service. Until a first answer arrives, a client's STOP could get lost.
    waiting = access.provider in ("whatsapp", "line") or (isinstance(access, twilio.TwilioAccess) and twilio.can_answer(access.sender))
    with storage() as db:
        replaced = _forget(db, actor, way) if before is not None and not same else None
        _one(db, "select vayad_private.save_message_account(%s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s, %s)",
             (*_actor(actor), account, way, new.provider, found.name, found.address, _json(found.details), sealed, waiting))
        view = message_apps(db, actor, setup)
    _leave(setup, owner, replaced)
    return view


@router.post("/{way}/disconnect", operation_id="disconnectMessageApp")
def disconnect(way: Way, actor: PersonalOwner) -> MessageApps:
    """The stored access is deleted at once. This also works while everything is switched off."""
    setup = message_setup()
    with storage() as db:
        gone = _forget(db, actor, way)
        view = message_apps(db, actor, setup)
    if setup is not None:
        _leave(setup, UUID(actor.subject), gone)
    return view


def _json(value: Mapping[str, str]) -> str:
    return TypeAdapter(dict[str, str]).dump_json(dict(value)).decode()
