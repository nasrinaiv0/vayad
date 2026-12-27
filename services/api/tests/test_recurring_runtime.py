import json
from pathlib import Path
from unittest.mock import MagicMock

import psycopg
import pytest
from fastapi.testclient import TestClient

from services.api.database import DATABASE_CA
from services.api.main import app

PATH = "/api/v1/automation/internal/recurring-drafts"
SECRET = "fixture" * 6
DB = "postgresql://runner:fictional-password@postgres.example.test/vayad?sslmode=disable"
HEADERS = {"Authorization": f"Bearer {SECRET}"}


@pytest.fixture(autouse=True)
def scheduled_runner(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("VAYAD_RECURRING_DRAFTS_ENABLED", "1")


def test_cron_configuration_uses_daily_schedule_and_only_main_deploys() -> None:
    config = json.loads((Path(__file__).resolve().parents[3] / "vercel.json").read_text())
    # Owner decision, 24 December 2026: a merge to main goes live by itself. No other branch deploys.
    assert config["git"]["deploymentEnabled"] == {"**": False, "main": True}
    assert [entry["schedule"] for entry in config["crons"] if entry["path"] == PATH] == ["0 17 * * *"]


@pytest.mark.parametrize("flag", [None, "0", "true"])
def test_configured_runner_requires_explicit_enablement(
    monkeypatch: pytest.MonkeyPatch, flag: str | None,
) -> None:
    monkeypatch.setenv("CRON_SECRET", SECRET)
    monkeypatch.setenv("VAYAD_RECURRING_DRAFTS_DATABASE_URL", DB)
    if flag is None:
        monkeypatch.delenv("VAYAD_RECURRING_DRAFTS_ENABLED")
    else:
        monkeypatch.setenv("VAYAD_RECURRING_DRAFTS_ENABLED", flag)
    connect = MagicMock()
    monkeypatch.setattr(psycopg, "connect", connect)
    with TestClient(app, base_url="http://localhost") as client:
        assert client.get(PATH, headers=HEADERS).status_code == 503
    connect.assert_not_called()


def test_blank_credentials_and_untrusted_requests_never_open_database(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    connect = MagicMock()
    monkeypatch.setattr(psycopg, "connect", connect)
    monkeypatch.setenv("CRON_SECRET", "")
    monkeypatch.setenv("VAYAD_RECURRING_DRAFTS_DATABASE_URL", DB)
    with TestClient(app, base_url="http://localhost") as client:
        assert client.get(PATH, headers=HEADERS).status_code == 503
        monkeypatch.setenv("CRON_SECRET", SECRET)
        assert client.get(PATH).status_code == 401
        assert client.get(PATH, headers={"Authorization": "Bearer mistaken"}).status_code == 401
        assert client.get(PATH, headers=[(b"authorization", b"Bearer \xff")]).status_code == 401
        assert client.get(
            PATH, headers=[("Authorization", HEADERS["Authorization"]),
                           ("Authorization", HEADERS["Authorization"])],
        ).status_code == 401
        monkeypatch.setenv("VAYAD_RECURRING_DRAFTS_DATABASE_URL", "")
        assert client.get(PATH, headers=HEADERS).status_code == 503
        monkeypatch.setenv("VAYAD_RECURRING_DRAFTS_DATABASE_URL", "postgresql:///local")
        assert client.get(PATH, headers=HEADERS).status_code == 503
        monkeypatch.setenv("VAYAD_RECURRING_DRAFTS_DATABASE_URL", DB + "&application_name=fixture")
        assert client.get(PATH, headers=HEADERS).status_code == 503
    connect.assert_not_called()


# A full batch of 50 starts another batch: see test_a_backlog_is_drained_in_independent_batches.
@pytest.mark.parametrize("drafts_created", [0, 2, 49])
def test_authorized_run_uses_only_the_fixed_database_operation(
    monkeypatch: pytest.MonkeyPatch, drafts_created: int,
) -> None:
    monkeypatch.setenv("CRON_SECRET", SECRET)
    monkeypatch.setenv("VAYAD_RECURRING_DRAFTS_DATABASE_URL", DB)
    connect = MagicMock()
    db = connect.return_value.__enter__.return_value
    db.execute.return_value.fetchone.side_effect = [(True,), (drafts_created,)]
    monkeypatch.setattr(psycopg, "connect", connect)
    with TestClient(app, base_url="http://localhost") as client:
        response = client.get(PATH + "?at=9999-01-01", headers=HEADERS)
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    assert response.json() == {"drafts_created": drafts_created}
    connect.assert_called_once_with(DB, sslmode="verify-full", sslrootcert=DATABASE_CA,
                                    gssencmode="disable", connect_timeout=5, prepare_threshold=None,
                                    application_name="vayad-recurring-scheduler")
    calls = db.execute.call_args_list
    assert calls[0].args == ("set local statement_timeout = '8s'",)
    assert calls[1].args == ("set local lock_timeout = '3s'",)
    assert calls[2].args[1] == ("vayad_recurring_runner",)
    assert calls[3].args[0].as_string() == 'set local role "vayad_recurring_runner"'
    assert calls[4].args == ("select vayad_private.run_recurring_drafts_now()",)


def test_scheduler_rejects_a_session_without_the_dedicated_role(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("CRON_SECRET", SECRET)
    monkeypatch.setenv("VAYAD_RECURRING_DRAFTS_DATABASE_URL", DB)
    connect = MagicMock()
    db = connect.return_value.__enter__.return_value
    db.execute.return_value.fetchone.return_value = (False,)
    monkeypatch.setattr(psycopg, "connect", connect)
    with TestClient(app, base_url="http://localhost") as client:
        assert client.get(PATH, headers=HEADERS).status_code == 503
    assert db.execute.call_count == 3


def test_database_failure_does_not_disclose_credentials(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture,
) -> None:
    monkeypatch.setenv("CRON_SECRET", SECRET)
    monkeypatch.setenv("VAYAD_RECURRING_DRAFTS_DATABASE_URL", DB)
    monkeypatch.setattr(psycopg, "connect", MagicMock(
        side_effect=psycopg.OperationalError(DB)))
    with TestClient(app, base_url="http://localhost") as client:
        response = client.get(PATH, headers=HEADERS)
    assert response.status_code == 503
    assert "fictional-password" not in response.text + caplog.text
    assert "postgres.example.test" not in response.text + caplog.text


def test_a_backlog_is_drained_in_independent_batches(monkeypatch: pytest.MonkeyPatch) -> None:
    from services.api import recurring_runtime

    monkeypatch.setenv("CRON_SECRET", SECRET)
    monkeypatch.setenv("VAYAD_RECURRING_DRAFTS_DATABASE_URL", DB)
    batches = iter([50, 50, 7])
    run = MagicMock(side_effect=lambda _url: next(batches))
    monkeypatch.setattr(recurring_runtime, "run_due_drafts", run)
    with TestClient(app, base_url="http://localhost") as client:
        assert client.get(PATH, headers=HEADERS).json() == {"drafts_created": 107}
    assert run.call_count == 3

    # A later batch failing keeps what earlier batches committed.
    calls = iter(range(2))

    def flaky(_url: str) -> int:
        if next(calls):
            raise psycopg.OperationalError("lost")
        return 50

    monkeypatch.setattr(recurring_runtime, "run_due_drafts", flaky)
    with TestClient(app, base_url="http://localhost") as client:
        assert client.get(PATH, headers=HEADERS).json() == {"drafts_created": 50}

    monkeypatch.setattr(recurring_runtime, "run_due_drafts", MagicMock(return_value=50))
    with TestClient(app, base_url="http://localhost") as client:
        assert client.get(PATH, headers=HEADERS).json() == {"drafts_created": 50 * recurring_runtime.MAX_BATCHES}


def test_an_invoice_that_could_not_be_made_is_said_in_the_log(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture,
) -> None:
    from services.api.recurring_runtime import run_due_drafts

    connect = MagicMock()
    db = connect.return_value.__enter__.return_value
    db.execute.return_value.fetchone.side_effect = [(True,), (3,)]
    monkeypatch.setattr(psycopg, "connect", connect)
    assert run_due_drafts(DB) == 3
    said = db.add_notice_handler.call_args.args[0]
    said(MagicMock(message_primary="Repeating invoice 7f could not be made (22023)"))
    assert "Repeating invoice 7f could not be made (22023)" in caplog.text
