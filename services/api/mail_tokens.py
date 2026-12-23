"""Server-side Gmail and Outlook OAuth token exchange, usable with an isolated transport."""
import re
from collections.abc import Collection
from dataclasses import dataclass, field, replace
from datetime import datetime, timedelta
from typing import Annotated
from urllib.parse import urlencode

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    ValidationError,
    field_validator,
)

from .mail import GMAIL_SCOPES, OUTLOOK_SCOPES, OAuthProviderConfig, Provider, Transport
from .mail_oauth import PROVIDERS

Opaque = Annotated[str, StringConstraints(pattern=r"^[!-~]+$", max_length=8192)]
MAX_TOKEN_RESPONSE_BYTES = 32_768
PKCE_VERIFIER = re.compile(r"[A-Za-z0-9._~-]{43,128}")
# Asked for only after the person accepted follow-ups. Neither provider can limit it to one sender; client_mail.py does.
READING: dict[Provider, str] = {"gmail": "https://www.googleapis.com/auth/gmail.readonly", "outlook": "https://graph.microsoft.com/Mail.Read"}


class TokenExchangeError(RuntimeError):
    """A safe diagnostic which never contains a provider response or OAuth credential."""


class AuthorizationEnded(TokenExchangeError):
    """The provider answered that this access is over. The person has to connect again."""


class ProviderTokens(BaseModel):
    model_config = ConfigDict(strict=True, extra="ignore")

    access_token: Opaque
    refresh_token: Opaque | None = None
    expires_in: Annotated[int, Field(gt=0, le=86400)]
    token_type: str
    scope: Annotated[str, Field(max_length=2048)] | None = None
    id_token: Opaque | None = None

    @field_validator("token_type")
    @classmethod
    def bearer_only(cls, value: str) -> str:
        if value.lower() != "bearer":
            raise ValueError("Only bearer tokens are supported")
        return value


@dataclass(frozen=True)
class MailTokens:
    provider: Provider
    access: str = field(repr=False)
    refresh: str = field(repr=False)
    expires_at: datetime
    scopes: frozenset[str]
    # Only present right after a code exchange; never sealed into the vault.
    identity_token: str | None = field(default=None, repr=False)


def with_reading(cfg: OAuthProviderConfig) -> OAuthProviderConfig:
    return replace(cfg, scopes=(*cfg.scopes, READING[cfg.name]))


def can_read(scopes: Collection[str]) -> bool:
    return any(scope in scopes for scope in READING.values())


def approved_mail_scopes(provider: Provider, scopes: frozenset[str], *, reading: bool = False) -> frozenset[str]:
    if provider == "gmail":
        normalized = frozenset(
            "email" if scope == "https://www.googleapis.com/auth/userinfo.email" else scope for scope in scopes
        )
        allowed, required = set(GMAIL_SCOPES), GMAIL_SCOPES[0]
    else:
        short = {"Mail.Send": OUTLOOK_SCOPES[0], "Mail.Read": READING["outlook"]}
        normalized = frozenset(short.get(scope, scope) for scope in scopes)
        allowed, required = set(OUTLOOK_SCOPES), OUTLOOK_SCOPES[0]
    if reading:
        allowed.add(READING[provider])
    if required not in normalized or normalized - allowed:
        raise TokenExchangeError("Mail provider granted an unexpected scope")
    return normalized


def require_mail_provider_config(cfg: OAuthProviderConfig, *, client_secret: str) -> None:
    authorize_url, token_url, scopes = PROVIDERS[cfg.name]
    if ((cfg.authorize_url, cfg.token_url) != (authorize_url, token_url) or cfg.scopes not in (scopes, (*scopes, READING[cfg.name]))
            or not 1 <= len(cfg.client_id) <= 256 or not 1 <= len(client_secret) <= 1024):
        raise TokenExchangeError("Mail provider configuration is unavailable")


def _exchange(
    cfg: OAuthProviderConfig, transport: Transport, *, client_secret: str, fields: dict[str, str],
    now: datetime, previous: MailTokens | None = None,
) -> MailTokens:
    require_mail_provider_config(cfg, client_secret=client_secret)
    if now.utcoffset() is None:
        raise TokenExchangeError("Mail provider configuration is unavailable")
    body = urlencode({"client_id": cfg.client_id, "client_secret": client_secret, **fields}).encode("ascii")
    try:
        status, _, payload = transport.post(
            cfg.token_url, headers={"Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json"},
            body=body,
        )
    except OSError:
        raise TokenExchangeError("Mail authorization response was unavailable") from None
    if status == 400:  # OAuth's "invalid_grant"; a wrong client secret answers 401
        raise AuthorizationEnded("Mail provider did not confirm authorization")
    if status != 200 or len(payload) > MAX_TOKEN_RESPONSE_BYTES:
        raise TokenExchangeError("Mail provider did not confirm authorization")
    try:
        response = ProviderTokens.model_validate_json(payload)
    except ValidationError:
        raise TokenExchangeError("Mail provider returned an invalid authorization response") from None

    reported = (frozenset(response.scope.split()) if response.scope is not None else
                previous.scopes if previous is not None else frozenset())
    scopes = approved_mail_scopes(cfg.name, reported, reading=can_read(cfg.scopes))
    if previous is not None and scopes - previous.scopes:
        raise TokenExchangeError("Mail refresh unexpectedly changed scopes")
    refresh = response.refresh_token or (previous.refresh if previous is not None else None)
    if refresh is None:
        raise TokenExchangeError("Mail provider did not grant offline access")
    return MailTokens(cfg.name, response.access_token, refresh, now + timedelta(seconds=response.expires_in), scopes,
                      response.id_token if previous is None else None)


def exchange_mail_code(
    cfg: OAuthProviderConfig, transport: Transport, *, client_secret: str, code: str,
    verifier: str, now: datetime,
) -> MailTokens:
    """Call only after the bound OAuth state was consumed and committed."""
    if not 1 <= len(code) <= 8192 or not PKCE_VERIFIER.fullmatch(verifier):
        raise TokenExchangeError("Invalid mail authorization code")
    return _exchange(cfg, transport, client_secret=client_secret, now=now,
                     fields={"grant_type": "authorization_code", "code": code, "code_verifier": verifier,
                             "redirect_uri": cfg.redirect_uri})


def refresh_mail_tokens(
    cfg: OAuthProviderConfig, transport: Transport, *, client_secret: str,
    previous: MailTokens, now: datetime,
) -> MailTokens:
    if previous.provider != cfg.name or not 1 <= len(previous.refresh) <= 8192:
        raise TokenExchangeError("Mail refresh credentials do not match the provider")
    approved_mail_scopes(previous.provider, previous.scopes, reading=can_read(cfg.scopes))
    return _exchange(cfg, transport, client_secret=client_secret, now=now, previous=previous,
                     fields={"grant_type": "refresh_token", "refresh_token": previous.refresh})
