"""Leased deletion exercises real sealed fixtures and fake remote services only."""
import json
from contextlib import nullcontext
from pathlib import Path
from unittest.mock import Mock
from uuid import UUID

import pytest
from fastapi.testclient import TestClient

from services.api import deletion_runner as runner
from services.api.main import app
from services.api.tests.test_delete_account import APPLE, BOT, OAUTH, REQUEST, World

PATH = "/api/v1/automation/internal/account-deletion"
SECRET = "fixture_only_" * 4
LEASE = UUID(int=222)


def test_schedule_polls_between_message_jobs() -> None:
    config = json.loads((Path(__file__).resolve().parents[3] / "vercel.json").read_text())
    assert [cron["schedule"] for cron in config["crons"] if cron["path"] == PATH] == ["7,22,37,52 * * * *"]


def test_disabled_or_untrusted_scheduler_never_contacts_database(monkeypatch: pytest.MonkeyPatch) -> None:
    work = Mock(return_value=False)
    monkeypatch.setattr(runner, "poll", work)
    monkeypatch.setenv("CRON_SECRET", SECRET)
    monkeypatch.delenv("VAYAD_DELETION_ENABLED", raising=False)
    client = TestClient(app, base_url="https://localhost")
    auth = {"Authorization": "Bearer " + SECRET}
    assert client.get(PATH).status_code == 401
    for flag in ("0", "true", ""):
        monkeypatch.setenv("VAYAD_DELETION_ENABLED", flag)
        assert client.get(PATH, headers=auth).json() == {"enabled": False, "completed": False}
    monkeypatch.delenv("VAYAD_DELETION_ENABLED")
    assert client.get(PATH, headers=auth).json() == {"enabled": False, "completed": False}
    monkeypatch.setenv("VAYAD_DELETION_ENABLED", "1")
    assert client.get(PATH).status_code == 401
    work.assert_not_called()
    assert client.get(PATH, headers=auth).json() == {"completed": False}
    work.assert_called_once()


def test_missing_database_never_looks_like_an_idle_healthy_worker(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("CRON_SECRET", SECRET)
    monkeypatch.setenv("VAYAD_DELETION_ENABLED", "1")
    monkeypatch.delenv("VAYAD_DELETION_DATABASE_URL", raising=False)
    client = TestClient(app, base_url="https://localhost")
    assert client.get(PATH, headers={"Authorization": "Bearer " + SECRET}).status_code == 503


@pytest.mark.parametrize("failure", ["none", "provider", "changed", "lease"])
def test_lease_is_checked_again_after_remote_calls(monkeypatch: pytest.MonkeyPatch, failure: str) -> None:
    world = World(monkeypatch)
    monkeypatch.setattr(runner, "apple_deletion_setup", lambda: APPLE)
    world.mailbox(1, "gmail", OAUTH)
    world.mailbox(2, "gmail", OAUTH, elsewhere=True)
    world.message_account(3, BOT)
    grant = APPLE.seal(UUID(REQUEST), "app", "apple.secret")
    db = Mock()
    actions: list[str] = []
    current = False

    def execute(sql: str, params: tuple[object, ...] = ()) -> Mock:
        nonlocal current
        name = sql.split("vayad_private.")[1].split("(")[0]
        actions.append(name)
        result = Mock()
        if name == "claim_due_deletion":
            result.fetchone.return_value = ((None if current else {"request_id": REQUEST, "lease": str(LEASE)}),)
            current = True
        else:
            assert params[:2] == (UUID(REQUEST), LEASE)
            if name == "due_apple_grant":
                result.fetchone.return_value = (grant,)
            elif name == "due_mailboxes":
                result.fetchall.return_value = [] if failure == "changed" and world.sent else world.db.boxes
            elif name == "due_message_accounts":
                result.fetchall.return_value = world.db.messages
            elif name == "finish_due_deletion":
                assert params[2] == grant
                result.fetchone.return_value = (failure != "lease",)
            else:
                assert name == "fail_due_deletion"
        return result

    db.execute.side_effect = execute
    monkeypatch.setattr(runner, "transaction", lambda _: nullcontext(db))
    if failure == "provider":
        world.status = 503
    if failure == "none":
        assert runner.process(db)
        assert len(world.sent) == 2 and len(world.asked) == 1
        assert not runner.process(db)
        assert actions.count("finish_due_deletion") == 1
    else:
        with pytest.raises((ValueError, RuntimeError)):
            runner.process(db)
        assert actions[-1] == "fail_due_deletion"
        assert ("finish_due_deletion" in actions) == (failure == "lease")


@pytest.mark.parametrize(("row", "expected"), [(None, 503), ((None,), 200)])
def test_blocked_claim_is_reported_separately_from_an_empty_queue(
    monkeypatch: pytest.MonkeyPatch, row: tuple[None] | None, expected: int,
) -> None:
    db = Mock()
    db.execute.return_value.fetchone.return_value = row
    monkeypatch.setenv("CRON_SECRET", SECRET)
    monkeypatch.setenv("VAYAD_DELETION_ENABLED", "1")
    monkeypatch.setattr(runner, "transaction", lambda _: nullcontext(db))
    monkeypatch.setattr(runner, "poll", lambda: runner.process(db))
    client = TestClient(app, base_url="https://localhost")
    response = client.get(PATH, headers={"Authorization": "Bearer " + SECRET})
    assert response.status_code == expected
    assert response.json() == ({"detail": runner.UNAVAILABLE} if row is None else {"completed": False})
    db.execute.assert_called_once()
