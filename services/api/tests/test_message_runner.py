"""The scheduled job for automatic reminders. The database and every service are stand-ins; nothing leaves this computer."""
from __future__ import annotations

import json
import logging
import threading
from datetime import date
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

import psycopg
import pytest
from fastapi.testclient import TestClient

from services.api.channels import wire
from services.api.channels.accounts import Access, Binding, message_setup, seal
from services.api.channels.wire import NoAnswer
from services.api.channels.words import WORDING
from services.api.main import app
from services.api.tests.message_fixtures import MESSAGE_ENV, Job
from services.api.tests.test_message_services import BOT, LINE, SEM, TW, WA, Service

SECRET = "s" * 40
OWNER, ACCOUNT, PLAN, LEASE = (UUID(int=n) for n in range(1, 5))
OK = (200, {"ok": True, "result": {"message_id": 5}})


class Queue(Job):
    """Hands out each waiting message once, the way take_message and decide_message do."""

    def __init__(self, monkeypatch: pytest.MonkeyPatch) -> None:
        super().__init__(monkeypatch)
        self.lock = threading.Lock()
        self.waiting: list[tuple[Any, ...]] = []
        self.claims: dict[UUID, dict[str, Any]] = {}
        self.finished: list[tuple[Any, ...]] = []
        self.known_as: str | None = None
        self.answers = {"take_message": self.take, "decide_message": self.decide, "finish_message": self.finish, "release_message": (None,)}

    def add(self, access: Access, words: str = "Hi Dirk, a friendly reminder.", to: str = "42", owner: UUID = OWNER, **facts: Any) -> UUID:
        setup, lease, send = message_setup(), uuid4(), uuid4()
        assert setup is not None
        self.waiting.append((PLAN, lease, 1, ACCOUNT, OWNER, access.provider, seal(setup.keys, Binding(owner, ACCOUNT, access.provider), access)))
        self.claims[lease] = {
            "send_id": str(send), "to": to, "channel": "sms" if access.provider in ("semaphore", "twilio") else access.provider, "words": words, "balance": "700.0000",
            "facts": {"wording": WORDING, "client_id": str(uuid4()), "client": "Dirk", "phone": "+639000000001", "title": "", "number": "INV-0103", "currency": "PHP",
                      "total": "1200.0000", "due_date": str(date(2027, 1, 5)), "business": "NasrinAI Software Development", "bank": "", "account_name": "", "account_number": "",
                      "methods": [], "steps": [], "accounts": {}} | facts}
        return send

    def take(self, providers: list[str], wording: str) -> tuple[Any, ...] | None:
        with self.lock:
            assert wording == WORDING and len(providers) == 5
            return self.waiting.pop(0) if self.waiting else None

    def decide(self, plan: UUID, lease: UUID, position: int, providers: list[str], wording: str) -> tuple[Any]:
        with self.lock:
            return (self.claims.pop(lease, None),)

    def finish(self, send: UUID, result: str, reference: str | None, reason: str | None, known_as: str | None) -> tuple[None]:
        self.finished.append((send, result, reference, reason))
        self.known_as = known_as
        return (None,)


@pytest.fixture
def queue(monkeypatch: pytest.MonkeyPatch) -> Queue:
    for name, value in MESSAGE_ENV.items():
        monkeypatch.setenv(name, value)
    monkeypatch.setenv("CRON_SECRET", SECRET)
    return Queue(monkeypatch)


def service(monkeypatch: pytest.MonkeyPatch, queue: Queue, *answers: Any) -> Service:
    fake = Service(*answers)

    def call(asked: wire.Call) -> wire.Reply:
        assert queue.open == 0, "a database connection was open while a service answered"
        return fake(asked)

    monkeypatch.setattr(wire, "https", call)
    return fake


def run(secret: str = SECRET) -> Any:
    return TestClient(app, base_url="https://localhost", raise_server_exceptions=False).get("/api/v1/automation/internal/messages", headers={"Authorization": f"Bearer {secret}"})


def test_one_reminder_goes_out_once_with_what_is_still_owed(queue: Queue, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.DEBUG)
    fake = service(monkeypatch, queue, OK)
    send = queue.add(BOT)
    assert run().json() == {"handled": 1, "sent": 1}
    assert run().json() == {"handled": 0, "sent": 0}
    [call] = fake.calls
    said = json.loads(call.body or b"")
    assert said["chat_id"] == 42 and "Invoice INV-0103: PHP 700.00, due Jan 5, 2027" in said["text"]
    assert queue.finished == [(send, "accepted", "5", None)]
    for private in (BOT.token, "Dirk", "INV-0103", "NasrinAI"):
        assert private not in caplog.text


@pytest.mark.parametrize(("access", "answer", "to"), [
    (WA, (200, {"contacts": [{"wa_id": "639000000001"}], "messages": [{"id": "wamid.9", "message_status": "accepted"}]}), "+639000000001"), (LINE, (200, {"sentMessages": [{"id": "9"}]}), "U" + "a" * 32),
    (SEM, (200, [{"message_id": 9, "status": "Queued"}]), "+639000000001"), (TW, (201, {"sid": "SM9", "status": "queued"}), "+639000000001")], ids=lambda value: getattr(value, "provider", ""))
def test_every_service_gets_its_own_kind_of_message(queue: Queue, monkeypatch: pytest.MonkeyPatch, access: Access, answer: Any, to: str) -> None:
    fake, send = service(monkeypatch, queue, answer), queue.add(access, to=to)
    assert run().json() == {"handled": 1, "sent": 1} and len(fake.calls) == 1
    assert queue.finished[0][:2] == (send, "accepted") and queue.finished[0][2]
    assert queue.known_as == (to if access is WA else None)  # only WhatsApp says how it writes the client's number


@pytest.mark.parametrize(("answer", "result"), [
    ((400, {"ok": False, "description": "Bad Request: chat not found"}), "refused"), ((401, {"ok": False}), "reconnect"), ((429, {"ok": False}), "later"),
    (NoAnswer(sent=False), "later"), (NoAnswer(sent=True), "unknown"), ((502, b"bad gateway"), "unknown"), ((403, {"ok": False, "description": "Forbidden: bot was blocked by the user"}), "blocked")])
def test_what_each_answer_means(queue: Queue, monkeypatch: pytest.MonkeyPatch, answer: Any, result: str) -> None:
    fake = service(monkeypatch, queue, answer)
    queue.add(BOT)
    assert run().json() == {"handled": 1, "sent": 0}
    assert [done[1] for done in queue.finished] == [result] and len(fake.calls) == 1  # never twice in one run


def test_nothing_goes_out_when_it_was_paid_or_stopped_after_it_was_taken(queue: Queue, monkeypatch: pytest.MonkeyPatch) -> None:
    fake = service(monkeypatch, queue)
    queue.add(BOT)
    queue.claims.clear()  # decide_message says no; the SQL test proves when
    assert run().json() == {"handled": 1, "sent": 0} and fake.calls == [] and queue.finished == []


def test_ten_reminders_and_two_runs_at_once_send_ten(queue: Queue, monkeypatch: pytest.MonkeyPatch) -> None:
    fake = service(monkeypatch, queue, *[OK] * 10)
    for _ in range(10):
        queue.add(BOT)
    answers: list[Any] = []
    runs = [threading.Thread(target=lambda: answers.append(run().json())) for _ in range(2)]
    for one in runs:
        one.start()
    for one in runs:
        one.join()
    assert sum(answer["sent"] for answer in answers) == 10 == len(fake.calls) == len({done[0] for done in queue.finished})


def test_access_that_cannot_be_opened_is_given_back_before_a_claim(queue: Queue, monkeypatch: pytest.MonkeyPatch) -> None:
    fake = service(monkeypatch, queue)
    queue.add(BOT, owner=UUID(int=99))
    assert run().json() == {"handled": 1, "sent": 0} and fake.calls == [] and queue.called("decide_message") == []
    assert queue.called("release_message")[0][::2] == (PLAN, ACCOUNT)


def test_a_text_the_network_would_block_is_never_sent(queue: Queue, monkeypatch: pytest.MonkeyPatch) -> None:
    fake = service(monkeypatch, queue)
    queue.add(SEM, words="Pay at pay.example.com", to="+639000000001")
    assert run().json()["sent"] == 0 and fake.calls == [] and queue.finished[0][1:] == ("refused", None, "text")


def test_a_surprise_while_sending_counts_as_unclear(queue: Queue, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture) -> None:
    def broken(_: wire.Call) -> wire.Reply:
        raise RuntimeError("secret detail")

    monkeypatch.setattr(wire, "https", broken)
    queue.add(BOT)
    assert run().json() == {"handled": 1, "sent": 0} and queue.finished[0][1] == "unknown" and "secret detail" not in caplog.text


def test_a_result_that_cannot_be_saved_is_left_for_the_next_run_to_call_unclear(queue: Queue, monkeypatch: pytest.MonkeyPatch) -> None:
    def away(*_: Any) -> None:
        raise psycopg.OperationalError("away")

    fake = service(monkeypatch, queue, OK)
    queue.answers["finish_message"] = away
    queue.add(BOT)
    assert run().status_code == 200 and len(fake.calls) == 1 and run().json()["handled"] == 0


def test_only_the_scheduler_and_only_when_switched_on(queue: Queue, monkeypatch: pytest.MonkeyPatch) -> None:
    fake = service(monkeypatch, queue)
    queue.add(BOT)
    assert run("x" * 40).status_code == 401 and TestClient(app, base_url="https://localhost").get("/api/v1/automation/internal/messages").status_code == 401
    monkeypatch.setenv("VAYAD_MESSAGES_ENABLED", "true")  # only "1" counts
    assert run().json() == {"handled": 0, "sent": 0} and queue.calls == []
    monkeypatch.setenv("VAYAD_MESSAGES_ENABLED", "1")
    for name in MESSAGE_ENV:
        if name.endswith("_ENABLED") and name != "VAYAD_MESSAGES_ENABLED":
            monkeypatch.delenv(name)
    assert run().json() == {"handled": 0, "sent": 0} and queue.calls == [] and fake.calls == []
    monkeypatch.setenv("VAYAD_TELEGRAM_ENABLED", "1")
    monkeypatch.delenv("VAYAD_MESSAGES_DATABASE_URL")
    assert run().status_code == 503
    monkeypatch.setenv("VAYAD_MESSAGES_DATABASE_URL", MESSAGE_ENV["VAYAD_MESSAGES_DATABASE_URL"])
    queue.failure = psycopg.OperationalError("away")
    assert run().status_code == 503


def test_the_schedule_calls_this_job() -> None:
    crons = json.loads((Path(__file__).resolve().parents[3] / "vercel.json").read_text())["crons"]
    assert {"path": "/api/v1/automation/internal/messages", "schedule": "*/15 * * * *"} in crons
