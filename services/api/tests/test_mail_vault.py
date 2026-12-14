from dataclasses import replace
from datetime import UTC, datetime, timedelta
from unittest.mock import MagicMock, Mock
from uuid import UUID

import pytest
from psycopg import OperationalError
from psycopg.pq import TransactionStatus

from services.api import mail
from services.api.mail_tokens import MailTokens, TokenExchangeError
from services.api.mail_vault import MailConnection, MailCredentialKeys, PostgresMailVault

from .test_email_adapters import MESSAGE
from .test_mail_oauth import CONFIG
from .test_mail_tokens import GMAIL_SCOPE, SECRET, token_response

CONNECTION = MailConnection(UUID(int=1), UUID(int=2), "gmail", MESSAGE.sender)
KEYS = MailCredentialKeys(2, {1: bytes(range(32)), 2: bytes(reversed(range(32)))})


def credentials(*, seconds: int = 90) -> MailTokens:
    return MailTokens("gmail", "example-access", "example-refresh", datetime.now(UTC) + timedelta(seconds=seconds),
                      frozenset({GMAIL_SCOPE, "openid", "email"}))


def test_encrypt_and_rotate_credentials_with_connection_bound_authentication() -> None:
    original = MailCredentialKeys(1, KEYS.keys)
    tokens = credentials()
    envelope = original.seal(CONNECTION, tokens)
    assert envelope[:3] == b"\x01\x00\x01"
    assert tokens.access.encode() not in envelope and tokens.refresh.encode() not in envelope
    assert original.seal(CONNECTION, tokens) != envelope
    assert KEYS.open(CONNECTION, envelope) == tokens

    rotated = KEYS.seal(CONNECTION, tokens)
    assert rotated[:3] == b"\x01\x00\x02" and KEYS.open(CONNECTION, rotated) == tokens
    with pytest.raises(mail.MailCredentialUnavailable):
        MailCredentialKeys(2, {2: KEYS.keys[2]}).open(CONNECTION, envelope)

    for other in (replace(CONNECTION, workspace=UUID(int=100)), replace(CONNECTION, connection=UUID(int=200)),
                  replace(CONNECTION, provider="outlook"), replace(CONNECTION, sender="other@example.test")):
        with pytest.raises(mail.MailCredentialUnavailable):
            KEYS.open(other, envelope)

    with pytest.raises(mail.MailCredentialUnavailable):
        KEYS.open(CONNECTION, envelope[:-1] + bytes([envelope[-1] ^ 1]))
    with pytest.raises(mail.MailCredentialUnavailable, match="unavailable"):
        KEYS.seal(CONNECTION, replace(tokens, access="token\nwith unsafe newline"))


def test_mail_adapter_checks_sender_and_revoked_or_expired_credentials_before_send(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(mail, "LIVE_PROVIDERS_VERIFIED", True)
    db = MagicMock()
    db.info.transaction_status = TransactionStatus.IDLE
    transport = Mock()
    vault = PostgresMailVault(db, CONNECTION, KEYS)
    adapter = mail.GmailAdapter(transport, vault)

    assert isinstance(adapter.send(replace(MESSAGE, sender="other@example.test"), CONNECTION.ref), mail.Permanent)
    assert isinstance(adapter.send(MESSAGE, "wrong-connection"), mail.Permanent)
    db.execute.assert_not_called()

    result = db.execute.return_value.fetchone
    result.return_value = (None,)
    assert isinstance(adapter.send(MESSAGE, CONNECTION.ref), mail.Permanent)
    result.return_value = (KEYS.seal(CONNECTION, credentials(seconds=-1)),)
    assert isinstance(adapter.send(MESSAGE, CONNECTION.ref), mail.Permanent)
    transport.post.assert_not_called()

    result.return_value = (KEYS.seal(CONNECTION, credentials()),)
    transport.post.return_value = 200, {}, b'{"id":"fixture-message"}'
    assert adapter.send(MESSAGE, CONNECTION.ref) == mail.Accepted("fixture-message")
    assert transport.post.call_args.kwargs["headers"]["Authorization"] == "Bearer example-access"


def test_refresh_commits_claim_before_transport_and_persists_rotating_token() -> None:
    db = MagicMock()
    db.info.transaction_status = TransactionStatus.IDLE
    tokens = credentials()
    db.execute.return_value.fetchone.side_effect = [(KEYS.seal(CONNECTION, tokens),), (True,)]
    transport = Mock()

    def provider_response(url: str, *, headers: dict[str, str], body: bytes) -> tuple[int, dict[str, str], bytes]:
        assert db.transaction.return_value.__exit__.call_count == 1
        assert b"refresh_token=example-refresh" in body
        return token_response(refresh_token="fictional-rotated-refresh-token")

    transport.post.side_effect = provider_response
    vault = PostgresMailVault(db, CONNECTION, KEYS)
    assert vault.refresh(CONFIG, transport, client_secret=SECRET)
    query_args = [call.args for call in db.execute.call_args_list if call.args[0].startswith("select")]
    assert len(query_args) == 2 and query_args[0][1][-1] == query_args[1][1][-3]
    replacement = KEYS.open(CONNECTION, query_args[1][1][-2])
    assert replacement.refresh == "fictional-rotated-refresh-token"
    assert db.transaction.return_value.__exit__.call_count == 2


def test_ambiguous_refresh_leaves_claim_and_prevents_a_blind_retry() -> None:
    db = MagicMock()
    db.info.transaction_status = TransactionStatus.IDLE
    db.execute.return_value.fetchone.side_effect = [(KEYS.seal(CONNECTION, credentials()),), (None,)]
    transport = Mock()
    transport.post.side_effect = TimeoutError("untrusted details")
    vault = PostgresMailVault(db, CONNECTION, KEYS)
    with pytest.raises(TokenExchangeError, match="unavailable"):
        vault.refresh(CONFIG, transport, client_secret=SECRET)
    assert not vault.refresh(CONFIG, transport, client_secret=SECRET)
    transport.post.assert_called_once()
    assert all("finish_mail_refresh" not in call.args[0] for call in db.execute.call_args_list)


@pytest.mark.parametrize("status", [TransactionStatus.INTRANS, TransactionStatus.INERROR])
def test_refresh_refuses_a_nested_transaction_on_an_autocommit_connection(
    status: TransactionStatus,
) -> None:
    db = MagicMock(autocommit=True)
    db.info.transaction_status = status
    transport = Mock()
    vault = PostgresMailVault(db, CONNECTION, KEYS)
    with pytest.raises(mail.MailCredentialUnavailable, match="idle autocommit"):
        vault.refresh(CONFIG, transport, client_secret=SECRET)
    db.execute.assert_not_called()
    transport.post.assert_not_called()


def test_database_unavailability_is_retryable_before_touching_provider(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(mail, "LIVE_PROVIDERS_VERIFIED", True)
    db = MagicMock(autocommit=True)
    db.info.transaction_status = TransactionStatus.IDLE
    db.execute.side_effect = OperationalError("Fictional diagnostic")
    transport = Mock()
    vault = PostgresMailVault(db, CONNECTION, KEYS)
    assert mail.GmailAdapter(transport, vault).send(MESSAGE, CONNECTION.ref) == mail.Transient(
        "Mail vault temporarily unavailable"
    )
    transport.post.assert_not_called()
