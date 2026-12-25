"""Connect a person's own mailbox, so an emailed invoice comes from their address.

Gmail and Outlook use the provider's own sign-in and ask only to send. Other mailboxes use an app password, tried
once before it is sealed and stored. Connecting never sends mail. Disconnecting deletes the stored access, and
withdraws it at Google.
"""
import base64
import hmac
import json
import re
import secrets
from datetime import UTC, datetime
from typing import Annotated, Any, Literal, Self
from uuid import UUID, uuid4

from fastapi import APIRouter, HTTPException
from pydantic import AfterValidator, Field, SecretStr, StringConstraints, model_validator

from .auth import Identity
from .domain import StrictModel
from .follow_ups import require_current, require_follow_ups
from .google_revocation import withdraw_google
from .mail import (
    MailCredentialUnavailable,
    OAuthProviderConfig,
    Provider,
    Transport,
    oauth_authorization_url,
    valid_email,
)
from .mail_connections import MailAuthorization, MailCompletion, ProviderId
from .mail_identity import connected_mailbox
from .mail_tokens import TokenExchangeError, can_read, exchange_mail_code, with_reading
from .mailbox_smtp import MailServer, SignInRefused, Unreachable, check
from .mailbox_store import (
    OFF,
    MailboxSetup,
    MailboxView,
    Person,
    StoredMailbox,
    log,
    mailbox_database,
    mailbox_setup,
    person,
    require_setup,
)
from .mailbox_vault import MailboxProvider, OAuthAccess, PasswordAccess, unseal
from .provider_http import ProviderHttpTransport

router = APIRouter(prefix="/api/v1/mailboxes")

SERVERS = {"yahoo": MailServer(host="smtp.mail.yahoo.com", port=465), "icloud": MailServer(host="smtp.mail.me.com", port=587)}
NAMES: dict[MailboxProvider, str] = {
    "gmail": "Google", "outlook": "Microsoft", "yahoo": "Yahoo", "icloud": "iCloud", "other": "The mail server"}
PASSWORD = re.compile(r"[\x20-\x7e]{1,256}")

# Tests replace this. It only ever reaches the addresses in provider_http.py.
transport: Transport = ProviderHttpTransport()

ERRORS: dict[int | str, dict[str, Any]] = {
    401: {"description": "Verified session required"},
    403: {"description": "A personal workspace is required, and Premium to connect"},
    409: {"description": "The sign-in expired or was already used, or ten mailboxes are connected"},
    422: {"description": "Invalid details, or the mailbox did not accept them"},
    429: {"description": "Ten tries in an hour"},
    502: {"description": "The mail provider could not be reached or did not confirm"},
    503: {"description": "Mailboxes are not available"},
}


def _address(value: str) -> str:
    if not valid_email(value):
        raise ValueError("Enter one valid email address")
    return value.lower()


def _password(value: SecretStr) -> SecretStr:
    text = value.get_secret_value()
    if not text.strip() or not PASSWORD.fullmatch(text):
        raise ValueError("Enter the app password")
    return value


class PasswordMailbox(StrictModel):
    provider: Literal["yahoo", "icloud", "other"]
    address: Annotated[str, StringConstraints(strip_whitespace=True, max_length=254), AfterValidator(_address)]
    password: Annotated[SecretStr, Field(strict=False), AfterValidator(_password)]
    server: MailServer | None = Field(default=None, description="Only for another mailbox. Yahoo and iCloud have fixed servers.")

    @model_validator(mode="after")
    def server_matches(self) -> Self:
        if (self.provider == "other") != (self.server is not None):
            raise ValueError("A mail server is needed only for another mailbox")
        return self

    def access(self) -> PasswordAccess:
        server = self.server or SERVERS[self.provider]
        password = self.password.get_secret_value()
        if self.provider != "other":
            password = password.replace(" ", "")  # shown in groups, typed or pasted with the gaps
        return PasswordAccess(host=server.host, port=server.port, username=self.address, password=password)


class MailboxSignIn(StrictModel):
    follow_ups: Annotated[str, StringConstraints(max_length=32)] | None = Field(
        default=None, description="The version of the follow-up page the person agreed to, to ask for reading as well.")


class MailboxOption(StrictModel):
    id: MailboxProvider
    available: bool


class Mailboxes(StrictModel):
    providers: list[MailboxOption]
    items: list[MailboxView]


class Disconnected(Mailboxes):
    withdrawn: bool = Field(description="True when the provider confirmed that Vayad's access ended. "
                                        "Otherwise the person removes Vayad, or the app password, there.")


def _options(setup: MailboxSetup | None) -> list[MailboxOption]:
    return [MailboxOption(id=name, available=setup is not None and (name not in ("gmail", "outlook") or name in setup.clients))
            for name in NAMES]


def mailboxes_configured() -> bool:
    return mailbox_setup() is not None


def _bound(setup: MailboxSetup, cfg: OAuthProviderConfig, who: Person, state: str) -> tuple[bytes, str]:
    """The stored form of a one-time state, and its PKCE verifier. Both belong to one person, session and provider."""
    context = json.dumps((state, str(who.owner), str(who.session), cfg.name, cfg.client_id, cfg.redirect_uri), separators=(",", ":")).encode()
    verifier = base64.urlsafe_b64encode(hmac.digest(setup.state_key, b"mailbox-pkce:" + context, "sha512")).decode().rstrip("=")
    return hmac.digest(setup.state_key, b"mailbox-state:" + context, "sha256"), verifier


def _client(setup: MailboxSetup, provider: Provider) -> tuple[OAuthProviderConfig, str]:
    if provider not in setup.clients:
        raise HTTPException(503, OFF)
    return setup.clients[provider]


@router.get("", operation_id="listMailboxes", responses=ERRORS)
def list_mailboxes(user: Identity) -> Mailboxes:
    who, setup = person(user, premium=False), mailbox_setup()
    if setup is None:
        return Mailboxes(providers=_options(None), items=[])
    with mailbox_database(setup, who) as store:
        return Mailboxes(providers=_options(setup), items=store.all())


@router.post("/password", operation_id="connectPasswordMailbox", responses=ERRORS)
def connect_password(request: PasswordMailbox, user: Identity) -> MailboxView:
    """Sign in once to prove the app password works, then store it sealed. Sends nothing."""
    who, setup = person(user, premium=True), require_setup()
    with mailbox_database(setup, who) as store:
        allowed = store.may_try()
    if not allowed:
        raise HTTPException(429, "You've tried ten times this hour. Try again later.")
    access = request.access()
    try:
        check(access)
    except SignInRefused:
        raise HTTPException(422, f"{NAMES[request.provider]} didn't accept that address and app password. "
                                 "Check both, or make a new app password.") from None
    except Unreachable:
        raise HTTPException(502, "Vayad couldn't connect securely to that mail server. Nothing was saved.") from None
    with mailbox_database(setup, who) as store:
        return store.save(uuid4(), request.provider, request.address, access)


@router.post("/{provider}/authorize", operation_id="authorizeMailbox", responses=ERRORS)
def authorize(provider: ProviderId, user: Identity, request: MailboxSignIn | None = None) -> MailAuthorization:
    """Asks only to send. It also asks to read when the person agreed to the current follow-up page."""
    who, setup = person(user, premium=True), require_setup()
    cfg, _ = _client(setup, provider)
    reading = request.follow_ups if request else None
    if reading is not None:
        require_follow_ups(provider)
        require_current(reading)
    state = secrets.token_urlsafe(32)
    digest, verifier = _bound(setup, cfg, who, state)
    with mailbox_database(setup, who) as store:
        store.begin_oauth(provider, digest)
        if reading is not None:
            store.ask_reading(digest, reading)
    return MailAuthorization(authorization_url=oauth_authorization_url(cfg if reading is None else with_reading(cfg), state=state, verifier=verifier))


@router.post("/{provider}/complete", operation_id="completeMailbox", responses=ERRORS)
def complete(provider: ProviderId, completion: MailCompletion, user: Identity) -> MailboxView:
    who, setup = person(user, premium=True), require_setup()
    cfg, secret = _client(setup, provider)
    digest, verifier = _bound(setup, cfg, who, completion.state)
    with mailbox_database(setup, who) as store:
        reading = store.asked_reading(digest)
        started = store.finish_oauth(provider, digest)  # used up before the code is exchanged
    if not started:
        raise HTTPException(409, "This sign-in expired. Start again.")
    now = datetime.now(UTC)
    try:
        tokens = exchange_mail_code(cfg if reading is None else with_reading(cfg), transport, client_secret=secret, code=completion.code, verifier=verifier, now=now)
        address = connected_mailbox(cfg, tokens.identity_token, now=now)
    except TokenExchangeError as error:
        log.warning("mailbox sign-in was not confirmed (%s)", error)
        raise HTTPException(502, f"{NAMES[provider]} didn't confirm the connection. Start again.") from None
    access = OAuthAccess(access=tokens.access, refresh=tokens.refresh, expires_at=tokens.expires_at, scopes=sorted(tokens.scopes))
    with mailbox_database(setup, who) as store:
        saved = store.save(uuid4(), provider, address, access)
        # A person can untick reading on the provider's page. The mailbox then only sends.
        agreed = store.accept_reading(saved.id, reading) if reading is not None and can_read(tokens.scopes) else None
        return agreed or saved


@router.post("/{mailbox_id}/disconnect", operation_id="disconnectMailbox", responses=ERRORS)
def disconnect(mailbox_id: UUID, user: Identity) -> Disconnected:
    """Delete the stored access, then withdraw it at the provider if that can be done from here. Doing it twice is fine."""
    who, setup = person(user, premium=False), require_setup()
    with mailbox_database(setup, who) as store:
        stored = store.read(mailbox_id)
        store.remove(mailbox_id)
        # Google withdraws everything Vayad may do with that mailbox, for every account that uses it.
        alone = stored is not None and stored.box.provider == "gmail" and not store.held_elsewhere(stored.box.address)
        left = store.all()
    withdrawn = alone and stored is not None and _withdraw(setup, stored)
    return Disconnected(providers=_options(setup), items=left, withdrawn=withdrawn)


def _withdraw(setup: MailboxSetup, stored: StoredMailbox) -> bool:
    try:
        access = unseal(setup.keys, stored.box, stored.envelope)
    except MailCredentialUnavailable:
        access = None
    done = isinstance(access, OAuthAccess) and withdraw_google(access.refresh, transport)
    if not done:
        log.warning("access to a disconnected mailbox was not withdrawn at Google")
    return done
