"""The client's page: the secret in the link is the only key, and opening it changes nothing."""
from collections.abc import Iterator
from contextlib import contextmanager
from hashlib import sha256
from types import SimpleNamespace
from typing import Any

import psycopg
import pytest
from fastapi.testclient import TestClient

from services.api import main, public_pages
from services.api.tests.mailbox_fixtures import ENV, FOLLOW_UP_ENV

TOKEN = "a" * 43
VIEW = {"business": "Altavera Studio", "label": "EST-22", "amount": "PHP 224.00", "due_date": "2027-01-10", "pay_on": None,
        "choices_left": 3, "earliest": "2027-01-05", "latest": "2027-03-05"}


class Table:
    def __init__(self) -> None:
        self.view: dict[str, Any] | None = dict(VIEW)
        self.answer = "saved"
        self.calls: list[tuple[str, tuple[Any, ...]]] = []
        self.failure: Exception | None = None

    @contextmanager
    def connect(self, *_: object, **__: object) -> Iterator[Table]:
        yield self

    def execute(self, sql: object, params: tuple[Any, ...] = ()) -> SimpleNamespace:
        text = str(sql)
        if "vayad_private." not in text:
            return SimpleNamespace(fetchone=lambda: (True,))
        if self.failure:
            raise self.failure
        name = text.split("vayad_private.")[1].split("(")[0]
        self.calls.append((name, params))
        if name == "choose_follow_up_date" and self.answer == "saved" and self.view:
            self.view |= {"pay_on": str(params[1]), "choices_left": 2}
        row = (self.view,) if name == "read_follow_up_choice" else (self.answer,)
        return SimpleNamespace(fetchone=lambda: row)


@pytest.fixture
def table(monkeypatch: pytest.MonkeyPatch) -> Table:
    state = Table()
    for name, value in (ENV | FOLLOW_UP_ENV).items():
        monkeypatch.setenv(name, value)
    monkeypatch.setattr(psycopg, "connect", state.connect)
    monkeypatch.setattr(public_pages, "door", public_pages.Door())
    return state


def call(path: str, **body: object) -> tuple[int, Any]:
    answer = TestClient(main.app, base_url="https://localhost").post(f"/api/v1/pay-date/{path}", json={"token": TOKEN} | body)
    return answer.status_code, answer.json()


def test_opening_the_page_changes_nothing_and_needs_no_account(table: Table) -> None:
    assert call("lookup") == (200, VIEW)
    assert table.calls == [("read_follow_up_choice", (sha256(TOKEN.encode()).digest(),))]


def test_a_chosen_date_is_saved_and_shown(table: Table) -> None:
    status, view = call("choose", date="2027-01-20")
    assert status == 200 and view["pay_on"] == "2027-01-20" and view["choices_left"] == 2
    assert [name for name, _ in table.calls] == ["choose_follow_up_date", "read_follow_up_choice"]


@pytest.mark.parametrize(("answer", "status"), [("closed", 404), ("limit", 409), ("date", 422)])
def test_a_date_that_is_not_possible_is_explained(table: Table, answer: str, status: int) -> None:
    table.answer = answer
    assert call("choose", date="2027-01-20")[0] == status


def test_an_old_or_invented_link_says_nothing_about_anyone(table: Table) -> None:
    table.view = None
    status, reply = call("lookup")
    assert status == 404 and "Altavera" not in str(reply)
    for token in ("a" * 42, "a" * 44, "a" * 42 + "/", ""):
        assert call("lookup", token=token)[0] == 422
    assert len(table.calls) == 1


def test_it_is_off_without_the_settings_and_quiet_about_problems(table: Table, monkeypatch: pytest.MonkeyPatch) -> None:
    table.failure = psycopg.OperationalError("private host detail")
    status, reply = call("lookup")
    assert status == 503 and "private" not in str(reply)
    monkeypatch.delenv("VAYAD_FOLLOW_UPS_ENABLED")
    table.failure = None
    assert call("lookup")[0] == call("choose", date="2027-01-20")[0] == 503 and table.calls == []
