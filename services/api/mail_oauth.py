"""Disposable and hosted adapters can use the same private one-time OAuth state store."""
import base64
import hmac
import json
import re
import secrets
from urllib.parse import urlsplit
from uuid import UUID

from psycopg import Connection, DatabaseError

from .auth import VerifiedPrincipal
from .database import is_idle_autocommit
from .mail import (
    GMAIL_SCOPES,
    OUTLOOK_SCOPES,
    OAuthProviderConfig,
    OAuthStart,
    oauth_authorization_url,
)

PROVIDERS = {
    "gmail": ("https://accounts.google.com/o/oauth2/v2/auth", "https://oauth2.googleapis.com/token", GMAIL_SCOPES),
    "outlook": ("https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
                "https://login.microsoftonline.com/common/oauth2/v2.0/token", OUTLOOK_SCOPES),
}
STATE = re.compile(r"[A-Za-z0-9_-]{43}")


def _bound_state(
    cfg: OAuthProviderConfig, principal: VerifiedPrincipal, state: str,
    key: bytes, redirect_allowlist: frozenset[str],
) -> tuple[tuple[UUID, UUID, UUID, str, str, bytes], str]:
    if (principal.role not in ("owner", "admin") or principal.session_id is None
            or principal.assurance not in ("aal1", "aal2")):
        raise PermissionError("Verified workspace manager required")
    try:
        workspace = UUID(principal.workspace)
        actor = UUID(principal.subject)
        session = UUID(principal.session_id)
    except ValueError:
        raise PermissionError("Verified workspace manager required") from None
    if not STATE.fullmatch(state):
        raise PermissionError("Invalid authorization state")
    if (not 32 <= len(key) <= 128 or not 1 <= len(cfg.client_id) <= 256
            or PROVIDERS.get(cfg.name) != (cfg.authorize_url, cfg.token_url, cfg.scopes)
            or cfg.redirect_uri not in redirect_allowlist):
        raise ValueError("Unapproved mail OAuth configuration")
    callback = urlsplit(cfg.redirect_uri)
    if (callback.scheme != "https" or not callback.hostname or callback.port not in (None, 443)
            or callback.username is not None or callback.fragment or callback.query):
        raise ValueError("Unapproved mail OAuth redirect")
    context = json.dumps((state, str(workspace), str(actor), str(session), cfg.name, cfg.client_id,
                          cfg.redirect_uri), separators=(",", ":")).encode()
    digest = hmac.digest(key, b"mail-state:" + context, "sha256")
    verifier = base64.urlsafe_b64encode(hmac.digest(key, b"mail-pkce:" + context, "sha512")).decode().rstrip("=")
    return (workspace, actor, session, principal.assurance, cfg.name, digest), verifier


def begin_mail_authorization(
    db: Connection[tuple[object, ...]], *, cfg: OAuthProviderConfig, principal: VerifiedPrincipal,
    key: bytes, redirect_allowlist: frozenset[str],
) -> OAuthStart:
    state = secrets.token_urlsafe(32)
    binding, verifier = _bound_state(cfg, principal, state, key, redirect_allowlist)
    if not is_idle_autocommit(db):
        raise ValueError("Mail OAuth requires an idle autocommit connection")
    with db.transaction():
        stored = db.execute("select vayad_private.begin_mail_oauth(%s,%s,%s,%s,%s,%s)", binding).fetchone()
        if stored != (True,):
            raise DatabaseError("Mail authorization could not be started")
    return OAuthStart(oauth_authorization_url(cfg, state=state, verifier=verifier), state)


def complete_mail_authorization(
    db: Connection[tuple[object, ...]], *, cfg: OAuthProviderConfig, principal: VerifiedPrincipal,
    state: str, key: bytes, redirect_allowlist: frozenset[str],
) -> str:
    """Consume exactly one state before the transport can exchange an authorization code."""
    binding, verifier = _bound_state(cfg, principal, state, key, redirect_allowlist)
    if not is_idle_autocommit(db):
        raise ValueError("Mail OAuth requires an idle autocommit connection")
    with db.transaction():
        consumed = db.execute(
            "select vayad_private.complete_mail_oauth(%s,%s,%s,%s,%s,%s)", binding,
        ).fetchone()
        if consumed != (True,):
            raise PermissionError("Mail authorization state expired or unknown")
    return verifier
