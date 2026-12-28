"""Leased deletion exercises real sealed fixtures and fake remote services only."""
from contextlib import nullcontext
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


def test_disabled_or_untrusted_scheduler_never_contacts_database(monkeypatch: pytest.MonkeyPatch) -> None:
    work = Mock(return_value=False)
    monkeypatch.setattr(runner, "poll", work)
    monkeypatch.setenv("CRON_SECRET", SECRET)
    monkeypatch.delenv("VAYAD_DELETION_ENABLED", raising=False)
    client = TestClient(app, base_url="https://localhost")
    auth = {"Authorization": "Bearer " + SECRET}
    assert client.get(PATH, headers=auth).status_code == 503
    monkeypatch.setenv("VAYAD_DELETION_ENABLED", "1")
    assert client.get(PATH).status_code == 401
    work.assert_not_called()
    assert client.get(PATH, headers=auth).json() == {"completed": False}
    work.assert_called_once()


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
