"""Provider contract checks without network access or mailbox credentials."""
import base64
import json
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Literal
from urllib.parse import parse_qs, urlparse

import pytest

from services.api import mail

MESSAGE = mail.Message(
    sender="sender@example.test", recipient="client@example.test", subject="Fictional invoice",
    text="Example message", idempotency_key="fictional-key",
)


@dataclass
class Sandbox:
    status: int
    payload: bytes = b""
    response_headers: dict[str, str] = field(default_factory=dict)
    sent: list[tuple[str, dict[str, str], bytes]] = field(default_factory=list)

    def post(self, url: str, *, headers: dict[str, str], body: bytes) -> tuple[int, dict[str, str], bytes]:
        self.sent.append((url, headers, body))
        return self.status, self.response_headers, self.payload

    def access_token(self, token_ref: str, *, provider: mail.Provider, sender: str) -> str:
        assert token_ref == "fictional-vault-ref" and sender == MESSAGE.sender
        assert provider in ("gmail", "outlook")
        return "fictional-token"


def test_provider_payloads_and_acknowledgements(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(mail, "LIVE_PROVIDERS_VERIFIED", True)
    gmail = Sandbox(200, b'{"id":"fictional-gmail-id"}')
    outlook = Sandbox(202)

    assert mail.GmailAdapter(gmail, gmail).send(MESSAGE, "fictional-vault-ref") == mail.Accepted(
        "fictional-gmail-id"
    )
    assert mail.OutlookAdapter(outlook, outlook).send(MESSAGE, "fictional-vault-ref") == mail.Accepted(
        "accepted"
    )
    gmail_url, gmail_headers, gmail_body = gmail.sent[0]
    raw = json.loads(gmail_body)["raw"]
    assert gmail_url == "https://gmail.googleapis.com/gmail/v1/users/me/messages/send"
    assert gmail_headers["Authorization"] == "Bearer fictional-token"
    assert b"To: client@example.test" in base64.urlsafe_b64decode(raw + "=" * (-len(raw) % 4))

    outlook_url, _, outlook_body = outlook.sent[0]
    assert outlook_url == "https://graph.microsoft.com/v1.0/me/sendMail"
    assert json.loads(outlook_body)["message"]["toRecipients"] == [
        {"emailAddress": {"address": "client@example.test"}}
    ]


@pytest.mark.parametrize("status,payload", [(200, b"[]"), (202, b""), (408, b""), (503, b"")])
def test_uncertain_send_does_not_request_a_retry(
        monkeypatch: pytest.MonkeyPatch, status: int, payload: bytes) -> None:
    monkeypatch.setattr(mail, "LIVE_PROVIDERS_VERIFIED", True)
    sandbox = Sandbox(status, payload)
    assert isinstance(
        mail.GmailAdapter(sandbox, sandbox).send(MESSAGE, "fictional-vault-ref"), mail.Ambiguous
    )


def test_explicit_throttling_honors_retry_after(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(mail, "LIVE_PROVIDERS_VERIFIED", True)
    sandbox = Sandbox(429, response_headers={"Retry-After": "15"})
    assert mail.OutlookAdapter(sandbox, sandbox).send(MESSAGE, "fictional-vault-ref") == mail.Transient(
        "provider 429", 15
    )


def test_provider_specific_offline_consent() -> None:
    store = mail.OAuthStateStore(secret=b"fictional-secret" * 3)
    redirect = "https://vayad.example.test/oauth/callback"
    now = datetime(2026, 12, 7, tzinfo=UTC)
    choices: tuple[tuple[Literal["gmail", "outlook"], tuple[str, ...]], ...] = (
        ("gmail", mail.GMAIL_SCOPES), ("outlook", mail.OUTLOOK_SCOPES),
    )
    for provider, scopes in choices:
        config = mail.OAuthProviderConfig(provider, "https://auth.example.test/authorize",
                                          "https://auth.example.test/token", scopes, "sandbox", redirect)
        authorization = store.begin(config, actor="sandbox-user", workspace_id="sandbox-workspace",
                                    now=now, redirect_allowlist=frozenset({redirect}))
        query = parse_qs(urlparse(authorization.url).query)
        assert query["code_challenge_method"] == ["S256"]
        if provider == "gmail":
            assert query["access_type"] == ["offline"]
        else:
            assert "access_type" not in query
            assert "offline_access" in query["scope"][0].split()
