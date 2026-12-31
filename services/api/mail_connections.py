"""Workspace mailbox connections: Gmail and Outlook via OAuth (authorization code + PKCE).

Flow: a workspace manager asks to connect (POST .../authorize) and is sent to the provider. The
provider returns the browser to GET .../oauth/{provider}/callback, which only forwards the code to
the app. The app then finishes the connection (POST .../complete) with the signed-in session that
started it; the bound one-time state, PKCE verifier, token exchange, mailbox identity and the
encrypted credential install all happen there.

Connecting never sends mail. Live sending stays off until LIVE_PROVIDERS_VERIFIED and the
provider reviews are complete; every provider without configured credentials reports itself as
unavailable.
"""
from __future__ import annotations

import base64
import binascii
import logging
import os
import re
from collections.abc import Iterator, Mapping
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Annotated, Any, Literal
from urllib.parse import urlencode
from uuid import UUID

import psycopg
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import RedirectResponse
from psycopg import Connection
from psycopg.errors import InsufficientPrivilege, InvalidParameterValue, NoDataFound
from pydantic import AwareDatetime, Field, StringConstraints, TypeAdapter

from .auth import Identity, VerifiedPrincipal, require_subscription
from .collection_api import require_workspace
from .database import DATABASE_CA, is_idle_autocommit, validate_database_url
from .domain import StrictModel
from .mail import MailCredentialUnavailable, OAuthProviderConfig, Provider, Transport
from .mail_identity import connected_mailbox
from .mail_oauth import PROVIDERS, STATE, begin_mail_authorization, complete_mail_authorization
from .mail_tokens import TokenExchangeError, exchange_mail_code
from .mail_vault import MailConnection, MailCredentialKeys, install_in_mail_transaction
from .provider_http import ProviderHttpTransport

router = APIRouter(prefix="/api/v1/mail")
log = logging.getLogger(__name__)

LOGIN = "vayad_mail_oauth_login"
PROVIDER_ENV: Mapping[Provider, str] = {"gmail": "GMAIL", "outlook": "OUTLOOK"}
ORIGIN = re.compile(r"https://[a-z0-9.-]{1,253}")
CODE = re.compile(r"[\x21-\x7e]{1,4096}")
RETURN_PATH = "/"

# The one network client for token exchange. Tests replace it with a sandbox transport.
transport: Transport = ProviderHttpTransport()


@dataclass(frozen=True)
class MailSetup:
    database_url: str = field(repr=False)
    state_key: bytes = field(repr=False)
    keys: MailCredentialKeys = field(repr=False)
    origin: str
    clients: Mapping[Provider, tuple[OAuthProviderConfig, str]] = field(repr=False)

    def redirect(self, provider: Provider) -> str:
        return redirect_uri(self.origin, provider)

    @property
    def allowlist(self) -> frozenset[str]:
        return frozenset(self.redirect(p) for p in PROVIDER_ENV)


def redirect_uri(origin: str, provider: Provider) -> str:
    return f"{origin}/api/v1/mail/oauth/{provider}/callback"


def decode_key(value: str) -> bytes:
    try:
        return base64.b64decode(value + "=" * (-len(value) % 4), altchars=b"-_", validate=True)
    except (binascii.Error, ValueError):
        return b""


def oauth_clients(origin: str) -> dict[Provider, tuple[OAuthProviderConfig, str]]:
    """The mail providers this deployment has registered with."""
    clients: dict[Provider, tuple[OAuthProviderConfig, str]] = {}
    for provider, prefix in PROVIDER_ENV.items():
        client_id = os.getenv(f"VAYAD_{prefix}_CLIENT_ID", "")
        secret = os.getenv(f"VAYAD_{prefix}_CLIENT_SECRET", "")
        if 1 <= len(client_id) <= 256 and 1 <= len(secret) <= 1024:
            authorize, token, scopes = PROVIDERS[provider]
            clients[provider] = (OAuthProviderConfig(provider, authorize, token, scopes, client_id,
                                                     redirect_uri(origin, provider)), secret)
    return clients


def credential_keys() -> MailCredentialKeys | None:
    keys: dict[int, bytes] = {}
    for item in os.getenv("VAYAD_MAIL_CREDENTIAL_KEYS", "").split(","):
        key_id, _, encoded = item.strip().partition(":")
        if not re.fullmatch(r"[0-9]{1,5}", key_id) or int(key_id) in keys:
            return None
        keys[int(key_id)] = decode_key(encoded)
    active = os.getenv("VAYAD_MAIL_CREDENTIAL_ACTIVE_KEY", "")
    if not re.fullmatch(r"[0-9]{1,5}", active) or int(active) not in keys:
        return None
    candidate = MailCredentialKeys(int(active), keys)
    try:
        # Earlier versions still protect connected mailboxes after a rotation.
        for version in keys:
            candidate.cipher(version)
    except MailCredentialUnavailable:
        return None
    return candidate


def mail_setup() -> MailSetup | None:
    """Read the deployment's mail configuration; None when any shared part is missing."""
    url = os.getenv("VAYAD_MAIL_DATABASE_URL", "")
    origin = os.getenv("VAYAD_PUBLIC_ORIGIN", "").rstrip("/")
    state_key = decode_key(os.getenv("VAYAD_MAIL_STATE_KEY", ""))
    keys = credential_keys()
    try:
        validate_database_url(url, expected_user=LOGIN)
    except ValueError:
        return None
    if not ORIGIN.fullmatch(origin) or not 32 <= len(state_key) <= 128 or keys is None:
        return None
    return MailSetup(url, state_key, keys, origin, oauth_clients(origin))


def configured_providers() -> frozenset[Provider]:
    setup = mail_setup()
    return frozenset(setup.clients) if setup is not None else frozenset()


# ---- Contract ---------------------------------------------------------------------------------

ProviderId = Literal["gmail", "outlook"]
ERRORS: dict[int | str, dict[str, Any]] = {
    401: {"description": "Verified session required"},
    403: {"description": "Active workspace owner or admin required"},
    404: {"description": "Mailbox connection unavailable"},
    409: {"description": "Authorization expired or was already used"},
    502: {"description": "The mail provider did not confirm the connection"},
    503: {"description": "Mail connections are not set up on this deployment"},
}


class MailProviderStatus(StrictModel):
    id: ProviderId
    available: bool


class MailConnectionView(StrictModel):
    id: Annotated[UUID, Field(strict=False)]
    provider: ProviderId
    sender: Annotated[str, Field(max_length=254)]
    status: Literal["connected", "expired", "error", "revoked"]
    ready: bool
    connected_at: Annotated[AwareDatetime, Field(strict=False)]


class MailConnections(StrictModel):
    providers: list[MailProviderStatus]
    items: list[MailConnectionView]


class MailAuthorization(StrictModel):
    authorization_url: Annotated[str, Field(max_length=4096)]


class MailCompletion(StrictModel):
    code: Annotated[str, StringConstraints(pattern=r"^[\x21-\x7e]{1,4096}$")]
    state: Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{43}$")]


CONNECTION_LIST = TypeAdapter(list[MailConnectionView])


# ---- Service (shared by the API and the disposable-database verifier) -------------------------

def manager(identity: Identity) -> VerifiedPrincipal:
    principal = require_workspace(identity)
    if principal.role not in ("owner", "admin") or principal.session_id is None or principal.assurance is None:
        raise HTTPException(403, "Active workspace owner or admin required")
    return principal


Manager = Annotated[VerifiedPrincipal, Depends(manager)]


def _actor(principal: VerifiedPrincipal) -> tuple[UUID, UUID, UUID, str]:
    assert principal.session_id is not None and principal.assurance is not None
    return UUID(principal.workspace), UUID(principal.subject), UUID(principal.session_id), principal.assurance


def list_connections(db: Connection[tuple[object, ...]], principal: VerifiedPrincipal) -> list[MailConnectionView]:
    row = db.execute("select vayad_private.list_mail_connections(%s,%s,%s,%s)", _actor(principal)).fetchone()
    if row is None:
        raise psycopg.DatabaseError("Missing mailbox list")
    return CONNECTION_LIST.validate_python(row[0])


def start_connection(db: Connection[tuple[object, ...]], setup: MailSetup, principal: VerifiedPrincipal,
                     provider: Provider) -> str:
    cfg, _ = setup.clients[provider]
    return begin_mail_authorization(db, cfg=cfg, principal=principal, key=setup.state_key,
                                    redirect_allowlist=setup.allowlist).url


def finish_connection(
    db: Connection[tuple[object, ...]], setup: MailSetup, principal: VerifiedPrincipal, provider: Provider,
    completion: MailCompletion, provider_transport: Transport, now: datetime,
) -> MailConnectionView:
    cfg, secret = setup.clients[provider]
    # Consumes the one-time state first, so a replayed code can never reach the provider.
    verifier = complete_mail_authorization(db, cfg=cfg, principal=principal, state=completion.state,
                                           key=setup.state_key, redirect_allowlist=setup.allowlist)
    tokens = exchange_mail_code(cfg, provider_transport, client_secret=secret, code=completion.code,
                                verifier=verifier, now=now)
    sender = connected_mailbox(cfg, tokens.identity_token, now=now)
    actor = _actor(principal)
    if not is_idle_autocommit(db):
        raise ValueError("Mail connections require an idle autocommit connection")
    # Prepare may remove the old credential. Persist only a confirmed, readable replacement.
    with db.transaction():
        db.execute("set local role vayad_mail_oauth")
        db.execute("set local statement_timeout = '5s'")
        db.execute("set local lock_timeout = '2s'")
        row = db.execute("select vayad_private.prepare_mail_connection(%s,%s,%s,%s,%s,%s)",
                         (*actor, provider, sender)).fetchone()
        if row is None or not isinstance(row[0], UUID):
            raise psycopg.DatabaseError("Missing mailbox connection")
        connection = MailConnection(actor[0], row[0], provider, sender)
        if not install_in_mail_transaction(db, principal=principal, connection=connection, keys=setup.keys, tokens=tokens):
            raise MailCredentialUnavailable("Mail credentials unavailable")
        view = db.execute("select vayad_private.read_mail_connection(%s,%s,%s,%s,%s)", (*actor, row[0])).fetchone()
        if view is None:
            raise psycopg.DatabaseError("Missing mailbox connection")
        result = MailConnectionView.model_validate(view[0])
        if not result.ready or result.id != connection.connection or result.sender != sender or result.provider != provider:
            raise MailCredentialUnavailable("Mailbox installation was not confirmed")
        return result


def disconnect(db: Connection[tuple[object, ...]], principal: VerifiedPrincipal, connection_id: UUID) -> MailConnectionView:
    row = db.execute("select vayad_private.revoke_mail_connection(%s,%s,%s,%s,%s)",
                     (*_actor(principal), connection_id)).fetchone()
    if row is None:
        raise psycopg.DatabaseError("Missing mailbox connection")
    return MailConnectionView.model_validate(row[0])


# ---- HTTP -------------------------------------------------------------------------------------

def require_setup(provider: Provider | None = None) -> MailSetup:
    setup = mail_setup()
    if setup is None or (provider is not None and provider not in setup.clients):
        raise HTTPException(503, "Mail connections are not set up on this deployment")
    return setup


@contextmanager
def mail_database(setup: MailSetup) -> Iterator[Connection[tuple[object, ...]]]:
    try:
        with psycopg.connect(setup.database_url, sslmode="verify-full", sslrootcert=DATABASE_CA, gssencmode="disable",
                             connect_timeout=3, prepare_threshold=None, autocommit=True,
                             application_name="vayad-mail-connections") as db:
            scoped = db.execute(
                "select session_user = %s and not (rolsuper or rolcreaterole or rolcreatedb or rolreplication"
                " or rolbypassrls) and pg_catalog.pg_has_role(session_user, 'vayad_mail_oauth', 'MEMBER')"
                " and not pg_catalog.pg_has_role(session_user, 'vayad_mail_delivery', 'MEMBER')"
                " from pg_catalog.pg_roles where rolname = session_user", (LOGIN,),
            ).fetchone()
            if scoped != (True,):
                raise psycopg.DatabaseError("Dedicated mail login required")
            db.execute("set role vayad_mail_oauth")
            db.execute("set statement_timeout = '5s'")
            db.execute("set lock_timeout = '2s'")
            yield db
    except HTTPException:
        raise
    except InsufficientPrivilege:
        raise HTTPException(403, "Active workspace owner or admin required") from None
    except PermissionError:
        raise HTTPException(409, "This connection request expired. Start again.") from None
    except NoDataFound:
        raise HTTPException(404, "Mailbox connection unavailable") from None
    except InvalidParameterValue:
        raise HTTPException(502, "The mail provider did not confirm the connection") from None
    except (psycopg.Error, OSError, ValueError, MailCredentialUnavailable) as error:
        log.warning("Mail connection storage failed (%s)", type(error).__name__)
        raise HTTPException(503, "Mail connections are temporarily unavailable") from None


def provider_statuses() -> list[MailProviderStatus]:
    ready = configured_providers()
    return [MailProviderStatus(id=p, available=p in ready) for p in ("gmail", "outlook")]


@router.get("/connections", operation_id="listMailConnections", responses=ERRORS,
             dependencies=[Depends(require_subscription)])
def get_mail_connections(principal: Manager) -> MailConnections:
    setup = mail_setup()
    if setup is None or not setup.clients:
        return MailConnections(providers=provider_statuses(), items=[])
    with mail_database(setup) as db:
        return MailConnections(providers=provider_statuses(), items=list_connections(db, principal))


@router.post("/connections/{provider}/authorize", operation_id="authorizeMailConnection", responses=ERRORS,
             dependencies=[Depends(require_subscription)])
def authorize_mail_connection(provider: ProviderId, principal: Manager) -> MailAuthorization:
    setup = require_setup(provider)
    with mail_database(setup) as db:
        return MailAuthorization(authorization_url=start_connection(db, setup, principal, provider))


@router.post("/connections/{provider}/complete", operation_id="completeMailConnection", responses=ERRORS,
             dependencies=[Depends(require_subscription)])
def complete_mail_connection(provider: ProviderId, completion: MailCompletion, principal: Manager) -> MailConnectionView:
    setup = require_setup(provider)
    try:
        with mail_database(setup) as db:
            return finish_connection(db, setup, principal, provider, completion, transport, datetime.now(UTC))
    except TokenExchangeError as error:
        log.warning("Mail provider exchange failed (%s)", error)
        raise HTTPException(502, "The mail provider did not confirm the connection") from None


@router.post("/connections/{connection_id}/disconnect", operation_id="disconnectMailConnection", responses=ERRORS)
def disconnect_mail_connection(connection_id: UUID, principal: Manager) -> MailConnectionView:
    setup = require_setup()
    with mail_database(setup) as db:
        return disconnect(db, principal, connection_id)


def _back_to_app(provider: ProviderId, **values: str) -> RedirectResponse:
    query = urlencode({"mail_provider": provider, **values})
    # Lands on the provider's own settings page, which finishes the connection.
    return RedirectResponse(f"{RETURN_PATH}?{query}#settings/email-{provider}", status_code=303,
                            headers={"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"})


@router.get("/oauth/{provider}/callback", operation_id="mailOAuthCallback", include_in_schema=False)
def mail_oauth_callback(
    provider: ProviderId,
    code: Annotated[str | None, Query(max_length=4096)] = None,
    state: Annotated[str | None, Query(max_length=64)] = None,
    error: Annotated[str | None, Query(max_length=128)] = None,
) -> RedirectResponse:
    """Hand the provider's answer to the app; nothing is exchanged or stored here."""
    if error is not None:
        return _back_to_app(provider, mail_result="denied" if error == "access_denied" else "failed")
    if code is None or state is None or not CODE.fullmatch(code) or not STATE.fullmatch(state):
        return _back_to_app(provider, mail_result="failed")
    return _back_to_app(provider, mail_code=code, mail_state=state)
