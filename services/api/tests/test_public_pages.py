"""The pages behind a client's link can't use up the database, and a genuine client still gets in."""
from collections.abc import Iterator
from contextlib import contextmanager

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from services.api import follow_up_choice, message_choice, public_pages
from services.api.main import app
from services.api.public_pages import A_MINUTE, AT_ONCE, WAIT

PAGES = ["pay-date/lookup", "pay-date/choose", "reminders/lookup", "reminders/agree", "reminders/stop"]
BODY = {"token": "a" * 43, "date": "2027-01-20", "time_zone": "Asia/Manila"}


@pytest.fixture
def opened(monkeypatch: pytest.MonkeyPatch) -> list[int]:
    """How often a page reached for the database."""
    times: list[int] = []

    @contextmanager
    def database() -> Iterator[None]:
        times.append(1)
        raise HTTPException(503, "off")
        yield

    monkeypatch.setattr(follow_up_choice, "_database", database)
    monkeypatch.setattr(message_choice, "_database", database)
    monkeypatch.setattr(public_pages, "door", public_pages.Door())
    return times


def ask(page: str = PAGES[0], address: str = "203.0.113.7", **headers: str) -> tuple[int, str | None]:
    wanted = {name: value for name, value in BODY.items() if name == "token" or page.endswith({"date": "choose", "time_zone": "agree"}[name])}
    answer = TestClient(app, base_url="https://localhost").post(f"/api/v1/{page}", json=wanted, headers={"x-vercel-forwarded-for": address} | headers)
    if answer.status_code == 429:
        assert answer.json() == {"detail": WAIT}
    return answer.status_code, answer.headers.get("retry-after")


@pytest.mark.parametrize("page", PAGES)
def test_one_address_can_only_try_so_often(opened: list[int], page: str) -> None:
    assert {ask(page) for _ in range(A_MINUTE)} == {(503, None)}
    assert ask(page) == (429, "60") and len(opened) == A_MINUTE
    # Somebody else is still let in. A name the visitor makes up for themselves changes nothing.
    assert ask(page, "203.0.113.8")[0] == 503
    assert ask(page, **{"x-forwarded-for": "203.0.113.9"})[0] == 429


def test_all_pages_count_together_and_a_minute_later_it_opens_again(opened: list[int], monkeypatch: pytest.MonkeyPatch) -> None:
    now = 1_000.0
    monkeypatch.setattr(public_pages, "monotonic", lambda: now)
    for turn in range(A_MINUTE):
        assert ask(PAGES[turn % len(PAGES)])[0] == 503
    now += 59
    assert ask("reminders/stop")[0] == 429
    now += 1
    assert ask("reminders/stop")[0] == 503


def test_a_block_of_version_6_addresses_is_one_visitor(opened: list[int]) -> None:
    for turn in range(A_MINUTE):
        assert ask(address=f"2001:db8:0:1::{turn:x}")[0] == 503
    assert ask(address="2001:db8:0:1:ffff::1")[0] == 429
    assert ask(address="2001:db8:0:2::1")[0] == 503


def test_many_addresses_together_leave_the_database_to_the_app(opened: list[int]) -> None:
    for _ in range(AT_ONCE):
        assert public_pages.door.places.acquire(blocking=False)
    assert ask()[0] == 429 and not opened
    public_pages.door.places.release()
    # The place comes back after every answer, also after a failed one.
    assert {ask(address=f"198.51.100.{turn}")[0] for turn in range(AT_ONCE * 3)} == {503}


def test_it_remembers_only_so_many_addresses(opened: list[int], monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(public_pages, "REMEMBERED", 5)
    for turn in range(20):
        ask(address=f"198.51.100.{turn}")
    assert len(public_pages.door.seen) <= 5
