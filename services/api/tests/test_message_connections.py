"""Connecting a business's own message account. Every service here is a stand-in."""
from __future__ import annotations

import json
import logging
from base64 import urlsafe_b64decode
from typing import Any
from unittest.mock import Mock
from uuid import UUID

import pytest

from services.api import auth
from services.api.channels import wire
from services.api.channels.accounts import Binding, message_setup, seal, unseal
from services.api.channels.telegram import TelegramAccess
from services.api.main import app
from services.api.message_connections import CHECK
from services.api.tests.message_fixtures import ACCOUNT_IDS, MESSAGE_ENV, Answers, account
from services.api.tests.test_client_profiles import Database, db
from services.api.tests.test_message_services import BOT, Service

__all__ = ["db"]
PATH = "/api/v1/message-apps"
ME = (200, {"ok": True, "result": {"first_name": "Luna reminders", "username": "luna_bot"}})
FREE, DONE = (200, {"ok": True, "result": {"url": ""}}), (200, {"ok": True, "result": True})


@pytest.fixture
def tables(db: Database, monkeypatch: pytest.MonkeyPatch) -> Answers:
    for name, value in MESSAGE_ENV.items():
        monkeypatch.setenv(name, value)
    return Answers(db)


def service(monkeypatch: pytest.MonkeyPatch, *answers: Any) -> Service:
    fake = Service(*answers)
    monkeypatch.setattr(wire, "https", fake)
    return fake


def owner(db: Database) -> UUID:
    """Whose session the tests use."""
    claims = db.headers["Authorization"].split(".")[1]
    return UUID(json.loads(urlsafe_b64decode(claims + "=" * (-len(claims) % 4)))["sub"])


def connect(db: Database, provider: str = "telegram", **fields: str) -> Any:
    return db.call("POST", PATH, {"provider": provider, "fields": fields or {"token": BOT.token}})


def test_everything_is_off_without_a_switch(db: Database, tables: Answers, monkeypatch: pytest.MonkeyPatch) -> None:
    fake = service(monkeypatch)
    monkeypatch.delenv("VAYAD_MESSAGES_ENABLED")
    page = db.call("GET", PATH).json()
    assert page["available"] is False and [(way["way"], way["providers"], way["account"]) for way in page["ways"]] == [(way, [], None) for way in ("telegram", "whatsapp", "line", "sms")]
    assert connect(db).status_code == 503 and connect(db).json() == {"detail": "Not available yet."}
    monkeypatch.setenv("VAYAD_MESSAGES_ENABLED", "1")
    monkeypatch.delenv("VAYAD_TELEGRAM_ENABLED")
    assert connect(db).status_code == 503 and [way["way"] for way in db.call("GET", PATH).json()["ways"] if way["providers"]] == ["whatsapp", "line", "sms"]
    monkeypatch.delenv("VAYAD_MESSAGES_DATABASE_URL")
    assert db.call("GET", PATH).json()["available"] is False
    assert fake.calls == []


def test_a_telegram_bot_is_checked_sealed_and_shown_without_its_token(db: Database, tables: Answers, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.DEBUG)
    fake = service(monkeypatch, ME, FREE, DONE)
    reply = connect(db, token=f" {BOT.token}\n")
    assert reply.status_code == 200, reply.text
    [saved] = [way["account"] for way in reply.json()["ways"] if way["account"]]
    assert (saved["name"], saved["address"], saved["state"], saved["replies_url"]) == ("Luna reminders", "@luna_bot", "ready", None)
    [(new, way, provider, *_, sealed, waiting)] = tables.called("save_message_account")
    setup = message_setup()
    assert setup is not None and (way, provider, waiting) == ("telegram", "telegram", False)
    assert unseal(setup.keys, Binding(owner(db), new, "telegram"), sealed) == BOT and BOT.token.encode() not in sealed
    hook = json.loads(fake.calls[-1].body or b"")
    assert hook["url"] == f"https://vayad.example/api/v1/message-apps/in/{new}" and hook["secret_token"] == setup.secret(new) and hook["drop_pending_updates"] is False
    assert BOT.token not in reply.text + caplog.text and tables.called("begin_message_check") == [()]


def test_a_wrong_token_is_told_and_never_saved(db: Database, tables: Answers, monkeypatch: pytest.MonkeyPatch) -> None:
    service(monkeypatch, (401, {"ok": False}))
    reply = connect(db)
    assert reply.status_code == 422 and reply.json()["detail"] == "Telegram doesn’t know this token. Copy it again from BotFather."
    fake = service(monkeypatch)
    for provider, fields, about in (("telegram", {"token": "hello"}, "telegram.token"), ("line", {"token": "a" * 60}, "line.secret"),
                                    ("whatsapp", {"token": "a" * 60, "app_secret": "0" * 32, "phone_id": "+63 900"}, "whatsapp.phone_id"),
                                    ("semaphore", {"key": "a" * 32, "sender": "MUCH TOO LONG"}, "semaphore.sender"), ("twilio", {"account": "1", "token": "0" * 32, "sender": "LUNA"}, "twilio.account")):
        reply = connect(db, provider, **fields)
        assert reply.status_code == 422 and reply.json()["detail"] == CHECK[about], reply.text
    assert connect(db, "telegram", token="a", other="b").status_code == 422
    assert fake.calls == [] and tables.called("save_message_account") == []


def test_ten_tries_an_hour(db: Database, tables: Answers, monkeypatch: pytest.MonkeyPatch) -> None:
    fake, tables.tries = service(monkeypatch), 10
    assert connect(db).status_code == 429 and fake.calls == []


def test_another_bot_replaces_the_first_and_the_same_one_keeps_its_place(db: Database, tables: Answers, monkeypatch: pytest.MonkeyPatch) -> None:
    tables.accounts = [account("telegram")]
    service(monkeypatch, ME, FREE, DONE)
    assert connect(db).status_code == 200
    assert str(tables.called("save_message_account")[0][0]) == ACCOUNT_IDS["telegram"] and tables.called("forget_message_account") == []

    setup = message_setup()
    assert setup is not None
    old = TelegramAccess(token="987654321:" + "z" * 35)
    tables.accounts = [account("telegram", address="@old_bot")]
    before = UUID(ACCOUNT_IDS["telegram"])
    tables.rows["forget_message_account"] = (before, "telegram", seal(setup.keys, Binding(owner(db), before, "telegram"), old))
    fake = service(monkeypatch, ME, FREE, DONE, DONE)
    assert connect(db).status_code == 200
    assert str(tables.called("save_message_account")[1][0]) != ACCOUNT_IDS["telegram"]
    assert fake.calls[-1].url.endswith(old.token + "/deleteWebhook")
    assert json.loads(fake.calls[-1].body or b"") == {"drop_pending_updates": False}  # a STOP that waits there is read when the bot comes back


def test_whatsapp_and_line_wait_until_an_answer_arrived(db: Database, tables: Answers, monkeypatch: pytest.MonkeyPatch) -> None:
    service(monkeypatch, (200, {"display_phone_number": "+63 900 000 0009", "verified_name": "Luna Studio"}))
    reply = connect(db, "whatsapp", token="EAA" + "b" * 60, app_secret="c" * 32, phone_id="100200300400", template="", language="")
    [saved] = [way["account"] for way in reply.json()["ways"] if way["account"]]
    assert saved["state"] == "waiting" and saved["replies_url"].startswith("https://vayad.example/api/v1/message-apps/in/") and len(saved["verify_code"]) == 43
    assert json.loads(tables.called("save_message_account")[0][5]) == {"number": "+63 900 000 0009", "template": "vayad_invoice_reminder", "language": "en"}
    assert reply.json()["template_text"].startswith("Hello {{1}}, this is a reminder from {{2}}.")


@pytest.mark.parametrize(("sender", "state"), [("+15005550006", "waiting"), ("LUNA", "ready"), ("MG" + "2" * 32, "ready")])
def test_a_twilio_number_waits_until_a_reply_reaches_vayad(db: Database, tables: Answers, monkeypatch: pytest.MonkeyPatch, sender: str, state: str) -> None:
    sid = "AC" + "0" * 32
    service(monkeypatch, (200, {"sid": sid, "status": "active", "friendly_name": "Luna"}))
    reply = connect(db, "twilio", account=sid, token="1" * 32, sender=sender)
    [saved] = [way["account"] for way in reply.json()["ways"] if way["account"]]
    assert (saved["state"], saved["address"]) == (state, sender)


@pytest.mark.parametrize("on", [True, False])
def test_one_tap_forgets_an_account_even_when_switched_off(db: Database, tables: Answers, monkeypatch: pytest.MonkeyPatch, on: bool) -> None:
    if not on:
        monkeypatch.delenv("VAYAD_MESSAGES_ENABLED")
    tables.rows["forget_message_account"] = (UUID(ACCOUNT_IDS["telegram"]), "telegram", b"x" * 40)  # access nobody can read any more
    fake = service(monkeypatch)
    assert db.call("POST", f"{PATH}/telegram/disconnect", {}).status_code == 200
    assert tables.called("forget_message_account") == [("telegram",)] and fake.calls == []
    assert db.call("POST", f"{PATH}/viber/disconnect", {}).status_code == 422


def test_only_a_paying_person_connects_and_everyone_can_disconnect(db: Database, tables: Answers, monkeypatch: pytest.MonkeyPatch) -> None:
    app.state.membership_resolver.resolve = Mock(return_value=auth.Membership("owner", False))
    fake = service(monkeypatch)
    tables.rows["forget_message_account"] = None
    assert connect(db).status_code == 403 and fake.calls == []
    assert db.call("GET", PATH).status_code == 200 and db.call("POST", f"{PATH}/telegram/disconnect", {}).status_code == 200


def test_the_app_knows_which_ways_exist(db: Database, tables: Answers, monkeypatch: pytest.MonkeyPatch) -> None:
    assert db.call("GET", "/api/v1/capabilities").json()["message_apps"] == ["telegram", "whatsapp", "line", "sms"]
    monkeypatch.delenv("VAYAD_SEMAPHORE_ENABLED")
    monkeypatch.delenv("VAYAD_TWILIO_ENABLED")
    assert db.call("GET", "/api/v1/capabilities").json()["message_apps"] == ["telegram", "whatsapp", "line"]
    monkeypatch.delenv("VAYAD_MESSAGES_ENABLED")
    assert db.call("GET", "/api/v1/capabilities").json()["message_apps"] == []
