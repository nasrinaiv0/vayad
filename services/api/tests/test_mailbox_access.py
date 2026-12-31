"""Mailbox and scheduled delivery connections must use the intended scoped identity."""
from unittest.mock import MagicMock

import psycopg
import pytest
from fastapi import HTTPException

from services.api.follow_ups import follow_up_setup
from services.api.mailbox_store import _transaction, mailbox_setup
from services.api.tests.mailbox_fixtures import ENV, FOLLOW_UP_ENV

MAILBOX = "postgresql://vayad_mailbox_login@db.fixture.example/fixtures"
RUNNER = "postgresql://vayad_follow_up_login@db.fixture.example/fixtures"


@pytest.mark.parametrize("suffix", ["", ".abcdefghijklmnopqrst"])
def test_direct_and_pooler_logins_work(monkeypatch: pytest.MonkeyPatch, suffix: str) -> None:
    for name, value in (ENV | FOLLOW_UP_ENV).items():
        monkeypatch.setenv(name, value)
    monkeypatch.setenv("VAYAD_MAILBOX_DATABASE_URL", MAILBOX.replace("@", suffix + "@"))
    monkeypatch.setenv("VAYAD_FOLLOW_UP_DATABASE_URL", RUNNER.replace("@", suffix + "@"))
    assert mailbox_setup() and follow_up_setup()


@pytest.mark.parametrize("bad", ["?user=wrong_fixture_user", "?hostaddr=127.0.0.1", "?options=fixture"])
def test_invalid_role_or_connection_parameters_keep_delivery_off(
    monkeypatch: pytest.MonkeyPatch, bad: str,
) -> None:
    for name, value in (ENV | FOLLOW_UP_ENV).items():
        monkeypatch.setenv(name, value)
    monkeypatch.setenv("VAYAD_MAILBOX_DATABASE_URL", MAILBOX)
    monkeypatch.setenv("VAYAD_FOLLOW_UP_DATABASE_URL", RUNNER + bad)
    assert mailbox_setup() and follow_up_setup() is None
    monkeypatch.setenv("VAYAD_MAILBOX_DATABASE_URL", MAILBOX + bad)
    monkeypatch.setenv("VAYAD_FOLLOW_UP_DATABASE_URL", RUNNER)
    assert mailbox_setup() is None and follow_up_setup() is None


def test_correctly_named_but_unscoped_login_cannot_read_mailboxes(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture,
) -> None:
    connect = MagicMock()
    db = connect.return_value.__enter__.return_value
    queries: list[str] = []

    def execute(sql: str, *_: object) -> MagicMock:
        queries.append(sql)
        result = MagicMock()
        result.fetchone.return_value = ("pg_auth_members" not in sql,)
        return result

    db.execute.side_effect = execute
    monkeypatch.setattr(psycopg, "connect", connect)
    with pytest.raises(HTTPException) as error, _transaction(MAILBOX):
        pytest.fail("Unscoped login was accepted")
    assert error.value.status_code == 503
    assert "vayad_mailbox_login" not in caplog.text
    assert all("set local role" not in q and "vayad_private." not in q for q in queries)
