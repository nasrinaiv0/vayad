import json
from datetime import UTC, datetime, timedelta
from unittest.mock import Mock
from urllib.parse import parse_qs

import pytest

from services.api.mail import OAuthProviderConfig
from services.api.mail_oauth import PROVIDERS
from services.api.mail_tokens import (
    TokenExchangeError,
    can_read,
    exchange_mail_code,
    refresh_mail_tokens,
    with_reading,
)

from .test_mail_oauth import CONFIG

NOW = datetime(2026, 12, 7, 12, tzinfo=UTC)
SECRET = "fixture-client-secret"
CODE = "fixture-authorization-code"
VERIFIER = "x" * 86
GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.send"


def token_response(**overrides: object) -> tuple[int, dict[str, str], bytes]:
    content = {"access_token": "fixture-access-token", "refresh_token": "fixture-refresh-token",
               "expires_in": 3600, "token_type": "Bearer",
               "scope": GMAIL_SCOPE + " openid https://www.googleapis.com/auth/userinfo.email"}
    return 200, {}, json.dumps(content | overrides).encode()


def test_exchange_pins_oauth_server_and_refresh_keeps_or_rotates_scoped_credentials() -> None:
    transport = Mock()
    transport.post.return_value = token_response()
    tokens = exchange_mail_code(CONFIG, transport, client_secret=SECRET, code=CODE, verifier=VERIFIER, now=NOW)
    endpoint = transport.post.call_args.args[0]
    data = parse_qs(transport.post.call_args.kwargs["body"].decode())
    assert endpoint == "https://oauth2.googleapis.com/token"
    assert data["grant_type"] == ["authorization_code"] and data["code_verifier"] == [VERIFIER]
    assert tokens.scopes == frozenset({GMAIL_SCOPE, "openid", "email"})
    assert tokens.expires_at == NOW + timedelta(hours=1)
    assert tokens.access not in repr(tokens) and tokens.refresh not in repr(tokens)

    transport.post.return_value = token_response(refresh_token=None, scope=None)
    retained = refresh_mail_tokens(CONFIG, transport, client_secret=SECRET, previous=tokens, now=NOW)
    assert retained.refresh == tokens.refresh
    assert parse_qs(transport.post.call_args.kwargs["body"].decode())["grant_type"] == ["refresh_token"]

    transport.post.return_value = token_response(refresh_token="fixture-rotated")
    assert refresh_mail_tokens(CONFIG, transport, client_secret=SECRET, previous=retained, now=NOW).refresh == "fixture-rotated"


@pytest.mark.parametrize("change", [
    {"scope": "https://mail.google.com/"}, {"scope": None}, {"expires_in": True},
    {"token_type": "Basic"}, {"refresh_token": None}, {"access_token": "line\nbreak"},
])
def test_exchange_rejects_unapproved_credentials_without_echoing_payload(change: dict[str, object]) -> None:
    transport = Mock()
    transport.post.return_value = token_response(**change)
    with pytest.raises(TokenExchangeError) as failure:
        exchange_mail_code(CONFIG, transport, client_secret=SECRET, code=CODE, verifier=VERIFIER, now=NOW)
    assert "fixture-" not in str(failure.value)
    transport.post.assert_called_once()


def test_ambiguous_token_exchange_is_not_retried() -> None:
    transport = Mock()
    transport.post.side_effect = TimeoutError("private provider details")
    with pytest.raises(TokenExchangeError, match="response was unavailable"):
        exchange_mail_code(CONFIG, transport, client_secret=SECRET, code=CODE, verifier=VERIFIER, now=NOW)
    transport.post.assert_called_once()


READING = {"gmail": "https://www.googleapis.com/auth/gmail.readonly", "outlook": "https://graph.microsoft.com/Mail.Read"}


@pytest.mark.parametrize("cfg", [CONFIG, OAuthProviderConfig("outlook", *PROVIDERS["outlook"], "fixture-client", "https://vayad.example/cb")])
def test_reading_is_only_asked_for_and_kept_when_the_person_agreed(cfg: OAuthProviderConfig) -> None:
    reading = with_reading(cfg)
    assert set(reading.scopes) - set(cfg.scopes) == {READING[cfg.name]} and READING[cfg.name] not in cfg.scopes
    transport = Mock()
    transport.post.return_value = token_response(scope=" ".join(reading.scopes))
    with pytest.raises(TokenExchangeError, match="unexpected scope"):
        exchange_mail_code(cfg, transport, client_secret=SECRET, code=CODE, verifier=VERIFIER, now=NOW)
    tokens = exchange_mail_code(reading, transport, client_secret=SECRET, code=CODE, verifier=VERIFIER, now=NOW)
    assert can_read(tokens.scopes)

    transport.post.return_value = token_response(scope=None)
    assert can_read(refresh_mail_tokens(reading, transport, client_secret=SECRET, previous=tokens, now=NOW).scopes)
    with pytest.raises(TokenExchangeError, match="unexpected scope"):
        refresh_mail_tokens(cfg, transport, client_secret=SECRET, previous=tokens, now=NOW)

    # The person can untick reading at the provider. Sending still works, and reading is never assumed.
    transport.post.return_value = token_response(scope=" ".join(cfg.scopes))
    assert not can_read(exchange_mail_code(reading, transport, client_secret=SECRET, code=CODE, verifier=VERIFIER, now=NOW).scopes)
    transport.post.return_value = token_response(scope=" ".join([*reading.scopes, "https://mail.google.com/"]))
    with pytest.raises(TokenExchangeError, match="unexpected scope"):
        exchange_mail_code(reading, transport, client_secret=SECRET, code=CODE, verifier=VERIFIER, now=NOW)
