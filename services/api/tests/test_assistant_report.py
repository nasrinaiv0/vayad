"""Reports of AI answers: who may send one, what is stored, and what happens when it cannot be."""
from __future__ import annotations

import logging
from collections.abc import Iterator
from contextlib import contextmanager
from types import SimpleNamespace
from uuid import UUID

import psycopg
import pytest
from fastapi.testclient import TestClient

from services.api import assistant_provider, assistant_report, auth
from services.api.main import app

SUBJECT = "80000000-0000-4000-8000-000000000001"
REPORT = "/api/v1/assistant/report"
BODY = {"feature": "chat", "reason": "wrong", "note": "The price is not mine", "answer": "Charge nothing."}
client = TestClient(app, base_url="https://localhost")


class FakeDatabase:
    def __init__(self) -> None:
        self.saved: list[tuple[object, ...]] = []
        self.reply: tuple[object, ...] = ("saved",)
        self.failure: Exception | None = None

    @contextmanager
    def open(self, url: str) -> Iterator[FakeDatabase]:
        assert url == "postgresql://synthetic"
        if self.failure:
            raise self.failure
        yield self

    def execute(self, query: str, values: tuple[object, ...]) -> FakeDatabase:
        assert query == "select vayad_private.report_ai_answer(%s, %s, %s, %s, %s)"
        self.saved.append(values)
        return self

    def fetchone(self) -> tuple[object, ...]:
        return self.reply


@pytest.fixture
def database(monkeypatch: pytest.MonkeyPatch) -> FakeDatabase:
    fake = FakeDatabase()
    monkeypatch.setattr(assistant_report, "design_quota_database", fake.open)
    monkeypatch.setitem(app.dependency_overrides, auth.principal,
                        lambda: auth.VerifiedPrincipal(SUBJECT, "personal:" + SUBJECT, True))
    monkeypatch.setattr(assistant_report, "principal", lambda _request: SimpleNamespace(subject=SUBJECT))
    monkeypatch.setenv("VAYAD_DESIGN_QUOTA_DATABASE_URL", "postgresql://synthetic")
    # A report goes to no AI provider, and still works while AI is off.
    monkeypatch.delenv("VAYAD_ARIES_HELP_ENABLED", raising=False)
    monkeypatch.setattr(assistant_provider, "transport", lambda *_: pytest.fail("a report reached the AI provider"))
    return fake


def test_a_report_keeps_the_answer_the_reason_and_the_note(database: FakeDatabase) -> None:
    reply = client.post(REPORT, json={**BODY, "note": "  The price is not mine\n"})
    assert (reply.status_code, reply.json()) == (200, {"saved": True})
    assert database.saved == [(UUID(SUBJECT), "chat", "wrong", "The price is not mine", "Charge nothing.")]


def test_the_note_can_be_left_out(database: FakeDatabase) -> None:
    body = {key: value for key, value in BODY.items() if key != "note"}
    assert client.post(REPORT, json=body).status_code == 200
    assert database.saved == [(UUID(SUBJECT), "chat", "wrong", "", "Charge nothing.")]


@pytest.mark.parametrize("change", [
    {"feature": "video"}, {"reason": "rude"}, {"note": "n" * 301}, {"answer": "  "}, {"answer": "a" * 4001},
    {"answer": "a\x00b"}, {"owner_id": SUBJECT},
])
def test_anything_else_is_refused_before_the_database(database: FakeDatabase, change: dict[str, object]) -> None:
    assert client.post(REPORT, json={**BODY, **change}).status_code == 422
    assert database.saved == []


def test_a_day_has_a_limit(database: FakeDatabase) -> None:
    database.reply = ("limit",)
    reply = client.post(REPORT, json=BODY)
    assert (reply.status_code, reply.json()["detail"]) == (429, "You sent 20 reports today. Try again tomorrow.")


@pytest.mark.parametrize("failure", [psycopg.OperationalError("secret host"), TimeoutError(), ValueError("no database")])
def test_a_report_that_was_not_saved_says_so_and_keeps_words_out_of_the_log(
    database: FakeDatabase, failure: Exception, caplog: pytest.LogCaptureFixture,
) -> None:
    database.failure = failure
    with caplog.at_level(logging.DEBUG):
        reply = client.post(REPORT, json=BODY)
    assert reply.status_code == 503 and "secret" not in reply.text
    assert "Charge nothing" not in caplog.text and "secret host" not in caplog.text


def test_a_free_account_can_report_the_designs_it_was_shown(database: FakeDatabase, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setitem(app.dependency_overrides, auth.principal,
                        lambda: auth.VerifiedPrincipal(SUBJECT, "personal:" + SUBJECT, False))
    assert client.post(REPORT, json={**BODY, "feature": "design"}).status_code == 200


def test_nobody_reports_without_an_account(database: FakeDatabase, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(assistant_report, "principal", lambda _request: None)
    assert client.post(REPORT, json=BODY).status_code == 401
    assert database.saved == []
