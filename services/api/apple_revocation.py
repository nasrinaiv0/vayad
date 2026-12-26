"""Sign in with Apple token exchange and revocation, used when an account is deleted.

Apple's contract: developer.apple.com/documentation/signinwithapplerestapi/revoke-tokens
Nothing here stores a token or reads settings. The caller supplies the key and transport.
"""
import json
import re
from dataclasses import dataclass, field
from datetime import datetime
from typing import Protocol
from urllib.parse import urlencode

import jwt

ISSUER = "https://appleid.apple.com"
TOKEN_URL = ISSUER + "/auth/token"
REVOKE_URL = ISSUER + "/auth/revoke"
# Apple allows six months. The secret is made for one request, so it lives for minutes.
CLIENT_SECRET_SECONDS = 300
OPAQUE = re.compile(r"[A-Za-z0-9._~+/=-]{1,2048}")
APPLE_ID = re.compile(r"[A-Z0-9]{10}")
CLIENT_ID = re.compile(r"[A-Za-z0-9.-]{1,155}")


class AppleRevocationError(RuntimeError):
    """An operator-safe failure without tokens, codes or provider text."""


class Transport(Protocol):
    def post(self, url: str, *, headers: dict[str, str], body: bytes) -> tuple[int, dict[str, str], bytes]: ...


@dataclass(frozen=True, slots=True)
class AppleSignInKey:
    team: str
    key_id: str
    client: str
    private_key: str = field(repr=False)

    def client_secret(self, now: datetime) -> str:
        if not (APPLE_ID.fullmatch(self.team) and APPLE_ID.fullmatch(self.key_id)
                and CLIENT_ID.fullmatch(self.client)) or now.utcoffset() is None:
            raise AppleRevocationError("Apple sign-in settings are incomplete")
        issued = int(now.timestamp())
        try:
            return jwt.encode({"iss": self.team, "iat": issued, "exp": issued + CLIENT_SECRET_SECONDS,
                               "aud": ISSUER, "sub": self.client},
                              self.private_key, algorithm="ES256", headers={"kid": self.key_id})
        except (jwt.PyJWTError, ValueError, TypeError):
            raise AppleRevocationError("Apple sign-in settings are incomplete") from None


@dataclass(frozen=True, slots=True)
class AppleAuthorization:
    """Apple's identifier for the person, to match with their account, and the token to revoke later."""
    subject: str
    refresh: str = field(repr=False)


def _post(url: str, form: dict[str, str], *, key: AppleSignInKey, transport: Transport, now: datetime) -> bytes:
    body = urlencode({"client_id": key.client, "client_secret": key.client_secret(now), **form}).encode("ascii")
    status, _, data = transport.post(url, headers={
        "Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json",
    }, body=body)
    if status != 200:
        raise AppleRevocationError("Apple did not accept the request")
    return data


def _opaque(value: object) -> str:
    if not isinstance(value, str) or not OPAQUE.fullmatch(value):
        raise AppleRevocationError("Apple authorization is invalid")
    return value


def exchange_code(code: str, *, key: AppleSignInKey, transport: Transport, now: datetime,
                  redirect_uri: str | None = None) -> AppleAuthorization:
    """Exchange a single-use code. The caller must match the subject with the signed-in account.

    A code from a browser needs the page Apple sent it back to. A code from the app has none.
    """
    form = {"code": _opaque(code), "grant_type": "authorization_code"} | ({"redirect_uri": redirect_uri} if redirect_uri else {})
    data = _post(TOKEN_URL, form, key=key, transport=transport, now=now)
    try:
        answer = json.loads(data)
        # The token comes straight from Apple over verified TLS (OpenID Connect Core 3.1.3.7), so
        # its claims are checked here without a second request for Apple's signing keys.
        claims = jwt.decode(_opaque(answer["id_token"]), options={"verify_signature": False})
        valid = claims["iss"] == ISSUER and claims["aud"] == key.client and claims["exp"] > now.timestamp()
        subject, refresh = _opaque(claims["sub"]), _opaque(answer["refresh_token"])
    except (jwt.PyJWTError, KeyError, TypeError, ValueError):
        raise AppleRevocationError("Apple authorization is invalid") from None
    if not valid:
        raise AppleRevocationError("Apple authorization is invalid")
    return AppleAuthorization(subject, refresh)


def revoke(refresh: str, *, key: AppleSignInKey, transport: Transport, now: datetime) -> None:
    """Return only after Apple confirms. Apple also confirms a token that was already invalid."""
    _post(REVOKE_URL, {"token": _opaque(refresh), "token_type_hint": "refresh_token"},
          key=key, transport=transport, now=now)
