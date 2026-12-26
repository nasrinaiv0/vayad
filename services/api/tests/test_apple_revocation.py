"""Sign in with Apple disconnection: exact requests, account binding and safe failures."""
from __future__ import annotations

import json
from dataclasses import replace
from datetime import UTC, datetime
from urllib.parse import parse_qs

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import Encoding, NoEncryption, PrivateFormat

from services.api.apple_revocation import (
    REVOKE_URL,
    TOKEN_URL,
    AppleRevocationError,
    AppleSignInKey,
    exchange_code,
    revoke,
)

NOW = datetime(2026, 12, 22, 12, tzinfo=UTC)
PRIVATE = ec.generate_private_key(ec.SECP256R1())
PEM = PRIVATE.private_bytes(Encoding.PEM, PrivateFormat.PKCS8, NoEncryption()).decode()
KEY = AppleSignInKey(team="DEF123GHIJ", key_id="ABC123DEFG", client="com.nasrinai.vayad", private_key=PEM)
SUBJECT = "001234.abcdef0123456789abcdef0123456789.0123"


class Apple:
    """Records each request and returns a prepared answer."""

    def __init__(self, status: int = 200, body: bytes = b"") -> None:
        self.status, self.body = status, body
        self.calls: list[tuple[str, dict[str, str], dict[str, list[str]]]] = []

    def post(self, url: str, *, headers: dict[str, str], body: bytes) -> tuple[int, dict[str, str], bytes]:
        self.calls.append((url, headers, parse_qs(body.decode(), strict_parsing=True)))
        return self.status, {}, self.body


def identity(**changes: object) -> str:
    claims: dict[str, object] = {"iss": "https://appleid.apple.com", "aud": KEY.client, "sub": SUBJECT,
                                 "exp": int(NOW.timestamp()) + 600}
    return jwt.encode(claims | changes, PRIVATE, algorithm="ES256")


def grant(**changes: object) -> bytes:
    return json.dumps({"access_token": "a1", "token_type": "Bearer", "expires_in": 3600,
                       "refresh_token": "r1.secret", "id_token": identity()} | changes).encode()


def test_code_exchange_sends_a_short_lived_client_secret_and_returns_the_bound_token() -> None:
    apple = Apple(body=grant())
    result = exchange_code("c0de.value", key=KEY, transport=apple, now=NOW)
    assert (result.subject, result.refresh) == (SUBJECT, "r1.secret")
    assert "r1.secret" not in repr(result) and "PRIVATE KEY" not in repr(KEY)
    [(url, headers, form)] = apple.calls
    assert url == TOKEN_URL == "https://appleid.apple.com/auth/token"
    assert headers["Content-Type"] == "application/x-www-form-urlencoded"
    secret = form.pop("client_secret")[0]
    assert form == {"client_id": [KEY.client], "code": ["c0de.value"], "grant_type": ["authorization_code"]}
    claims = jwt.decode(secret, PRIVATE.public_key(), algorithms=["ES256"], audience="https://appleid.apple.com",
                        options={"verify_exp": False, "verify_iat": False})
    assert jwt.get_unverified_header(secret)["kid"] == KEY.key_id
    assert (claims["iss"], claims["sub"], claims["iat"]) == (KEY.team, KEY.client, int(NOW.timestamp()))
    assert claims["exp"] - claims["iat"] == 300


def test_a_browsers_code_is_exchanged_with_the_page_it_came_back_to() -> None:
    web = replace(KEY, client=KEY.client + ".web")
    apple = Apple(body=grant(id_token=identity(aud=web.client)))
    back = "https://vayad.example/api/v1/account/deletion/apple/callback"
    assert exchange_code("c0de", key=web, transport=apple, now=NOW, redirect_uri=back).subject == SUBJECT
    assert apple.calls[0][2]["redirect_uri"] == [back] and apple.calls[0][2]["client_id"] == [web.client]
    # A token for the iPhone app is not one for the web, although both belong to Vayad.
    with pytest.raises(AppleRevocationError):
        exchange_code("c0de", key=web, transport=Apple(body=grant()), now=NOW, redirect_uri=back)


@pytest.mark.parametrize("body", [
    grant(id_token=identity(aud="com.other.app")),
    grant(id_token=identity(iss="https://evil.example")),
    grant(id_token=identity(exp=int(NOW.timestamp()) - 1)),
    grant(id_token=identity(sub="")),
    grant(id_token="not-a-token"),
    grant(refresh_token=""),
    grant(refresh_token="has space"),
    grant(refresh_token=7),
    b"[]", b"not json", b"\xff", b"",
])
def test_an_answer_for_another_app_or_without_a_usable_token_is_refused(body: bytes) -> None:
    with pytest.raises(AppleRevocationError) as failure:
        exchange_code("c0de", key=KEY, transport=Apple(body=body), now=NOW)
    assert "r1.secret" not in str(failure.value) and failure.value.__cause__ is None


@pytest.mark.parametrize("code", ["", "a b", "a&client_id=x\n", "x" * 2049])
def test_a_malformed_code_never_reaches_apple(code: str) -> None:
    apple = Apple(body=grant())
    with pytest.raises(AppleRevocationError):
        exchange_code(code, key=KEY, transport=apple, now=NOW)
    assert apple.calls == []


def test_revoking_sends_the_refresh_token_and_accepts_apples_empty_success() -> None:
    apple = Apple()
    revoke("r1.secret", key=KEY, transport=apple, now=NOW)
    [(url, _, form)] = apple.calls
    assert url == REVOKE_URL == "https://appleid.apple.com/auth/revoke"
    form.pop("client_secret")
    assert form == {"client_id": [KEY.client], "token": ["r1.secret"], "token_type_hint": ["refresh_token"]}


@pytest.mark.parametrize("status", [302, 400, 401, 429, 500])
def test_a_refusal_is_reported_and_never_treated_as_disconnected(status: int) -> None:
    with pytest.raises(AppleRevocationError):
        revoke("r1.secret", key=KEY, transport=Apple(status=status), now=NOW)
    with pytest.raises(AppleRevocationError):
        exchange_code("c0de", key=KEY, transport=Apple(status=status, body=grant()), now=NOW)


@pytest.mark.parametrize("changes", [
    {"team": "short"}, {"key_id": ""}, {"client": "bad client"}, {"private_key": "nonsense"},
])
def test_incomplete_settings_stay_unavailable(changes: dict[str, str]) -> None:
    fields = {"team": KEY.team, "key_id": KEY.key_id, "client": KEY.client, "private_key": PEM} | changes
    apple = Apple()
    with pytest.raises(AppleRevocationError):
        revoke("r1", key=AppleSignInKey(**fields), transport=apple, now=NOW)
    assert apple.calls == []
