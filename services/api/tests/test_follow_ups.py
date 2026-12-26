"""Starting and steering follow-ups: only after an email went out, and only where the person accepted reading."""
import json
from collections.abc import Iterator
from datetime import date, datetime, timedelta
from hashlib import sha256
from typing import Any
from uuid import UUID
from zoneinfo import ZoneInfo

import psycopg
import pytest

from services.api import follow_ups
from services.api.client_mail import ReadFailed, ReadRefused
from services.api.follow_ups import VERSION, choice_token, reminder_days
from services.api.mail import GMAIL_SCOPES
from services.api.mail_connections import decode_key
from services.api.mail_tokens import READING
from services.api.mailbox_vault import MailboxProvider, PasswordAccess
from services.api.tests.mailbox_fixtures import ENV, FOLLOW_UP_ENV, SUBJECT, person
from services.api.tests.test_design_pdf import body as invoice
from services.api.tests.test_mailbox_send import SPEC
from services.api.tests.test_mailbox_send import World as SendWorld
from services.api.tests.test_mailbox_send import world as send_world  # noqa: F401
from services.api.tests.test_mailboxes import World as BoxWorld
from services.api.tests.test_mailboxes import begin
from services.api.tests.test_mailboxes import world as box_world  # noqa: F401

PATH = "/api/v1/follow-ups"
ZONE = "Asia/Manila"
SEND_ID = "93000000-0000-4000-8000-000000000001"


@pytest.fixture(autouse=True)
def follow_ups_on(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    for name, value in FOLLOW_UP_ENV.items():
        monkeypatch.setenv(name, value)
    yield


def call(path: str, body: object = None) -> tuple[int, Any]:
    from fastapi.testclient import TestClient

    from services.api import main
    http = TestClient(main.app, base_url="https://localhost")
    answer = http.get(PATH + path) if body is None else http.post(PATH + path, json=body)
    return answer.status_code, answer.json()


def today() -> date:
    return datetime.now(ZoneInfo(ZONE)).date()


def draft(due: date) -> dict[str, Any]:
    made: dict[str, Any] = invoice(SPEC)
    made["invoice"] |= {"issue_date": str(due - timedelta(days=30)), "due_date": str(due)}
    return made


def request(box: UUID, due: date, *, kinds: tuple[str, ...] = ("before", "due", "after"), **plan: object) -> dict[str, Any]:
    days: dict[str, str] = {kind: str(day) for kind, day in reminder_days(due, today()).items()}
    return {"email": {"draft": draft(due), "mailbox_id": str(box), "to": "client@example.test", "send_id": SEND_ID},
            "plan": {"time_zone": ZONE, "reminders": [{"kind": k, "on": days.get(k, str(today())), "text": f"Text {k}"} for k in kinds],
                     "weekly": "Text weekly", "chosen": "Text chosen", **plan}}


def emailed(world: SendWorld, due: date, *, provider: MailboxProvider = "yahoo", accepted: bool = True) -> UUID:
    box = world.connect(provider)
    if accepted:
        world.tables.boxes[box]["reads_version"] = VERSION
    assert world.send(box, draft=draft(due), message="", to="client@example.test", send_id=SEND_ID)[0] == 200
    return box


def test_reminders_are_never_planned_for_today_or_the_past() -> None:
    now = date(2026, 12, 23)
    assert reminder_days(date(2027, 1, 10), now) == {"before": date(2027, 1, 7), "due": date(2027, 1, 10), "after": date(2027, 1, 17)}
    assert reminder_days(date(2026, 12, 25), now) == {"due": date(2026, 12, 25), "after": date(2027, 1, 1)}
    assert reminder_days(now, now) == {"after": date(2026, 12, 30)}
    assert reminder_days(date(2026, 11, 1), now) == {"after": date(2026, 12, 30)}


def test_starting_uses_the_email_that_was_sent(send_world: SendWorld) -> None:  # noqa: F811
    due = today() + timedelta(days=10)
    box = emailed(send_world, due)
    status, made = call("", request(box, due))
    assert status == 200, made
    assert {k: made[k] for k in ("client", "mailbox", "label", "amount", "due_date", "status", "next_on")} == {
        "client": "client@example.test", "mailbox": "studio@example.test", "label": "INV-22", "amount": "PHP 224.00",
        "due_date": str(due), "status": "active", "next_on": str(today() + timedelta(days=7))}
    [row] = send_world.tables.follow_ups.values()
    details = row["details"]
    assert details["business"] == "Altavera Studio" and details["subject"] == "Invoice INV-22 from Altavera Studio" and details["time_zone"] == ZONE
    assert f"Message-ID: {details['message_id']}".encode() in send_world.smtp[0][3], "a reminder joins the same conversation"
    assert details["wording"] == {"before": "Text before", "due": "Text due", "after": "Text after", "weekly": "Text weekly", "chosen": "Text chosen"}
    assert [step["kind"] for step in row["steps"]] == ["before", "due", "after"]
    # The database keeps only the fingerprint of the client's link.
    token = choice_token(decode_key(ENV["VAYAD_MAIL_STATE_KEY"]), row["id"])
    assert row["choice"] == sha256(token.encode()).digest() and token not in json.dumps(made) and len(token) == 43
    assert call("", request(box, due))[1]["id"] == made["id"] and len(send_world.tables.follow_ups) == 1


def test_an_email_that_was_not_sent_cannot_be_followed_up(send_world: SendWorld) -> None:  # noqa: F811
    due = today() + timedelta(days=10)
    box = emailed(send_world, due)
    other = request(box, due)
    other["email"]["to"] = "someone-else@example.test"
    status, reply = call("", other)
    assert status == 409 and "Email" in reply["detail"]
    nobody = request(box, due)
    nobody["email"]["mailbox_id"] = None
    assert call("", nobody)[0] == 422 and send_world.tables.follow_ups == {}


def test_a_mailbox_without_a_current_acceptance_is_refused(send_world: SendWorld) -> None:  # noqa: F811
    due = today() + timedelta(days=10)
    box = emailed(send_world, due, accepted=False)
    assert call("", request(box, due))[0] == 409
    send_world.tables.boxes[box]["reads_version"] = "an-older-page"
    assert call("", request(box, due))[0] == 409 and send_world.tables.follow_ups == {}


@pytest.mark.parametrize("change", [
    {"reminders": []}, {"reminders": [{"kind": "after", "on": "2020-01-01", "text": "x"}]}, {"time_zone": "Nowhere/Else"}, {"time_zone": "../etc"},
    {"weekly": ""}, {"chosen": "x" * 501}, {"weekly": "a\x00b"}, {"weekly": "   "}])
def test_a_plan_that_is_not_the_one_shown_is_refused(send_world: SendWorld, change: dict[str, Any]) -> None:  # noqa: F811
    due = today() + timedelta(days=10)
    box = emailed(send_world, due)
    assert call("", request(box, due, **change))[0] in (409, 422) and send_world.tables.follow_ups == {}


def test_a_repeated_kind_is_refused(send_world: SendWorld) -> None:  # noqa: F811
    due = today() + timedelta(days=10)
    box = emailed(send_world, due)
    assert call("", request(box, due, kinds=("due", "due")))[0] == 422


def test_pause_continue_remove_and_pause_everything(send_world: SendWorld) -> None:  # noqa: F811
    due = today() + timedelta(days=10)
    made = call("", request(emailed(send_world, due), due))[1]
    status, listed = call("")
    assert status == 200 and listed["available"] and listed["version"] == VERSION and not listed["paused"] and listed["items"] == [made]
    assert set(listed["providers"]) == {"gmail", "outlook", "yahoo", "icloud", "other"}
    assert call(f"/{made['id']}/pause", {})[1]["items"][0]["status"] == "paused"
    assert call(f"/{made['id']}/continue", {})[1]["items"][0]["status"] == "active"
    assert call("/pause-all", {"paused": True})[1]["paused"] is True
    send_world.user = person(premium=False)  # a person whose plan ended can still stop and delete everything
    assert call(f"/{made['id']}/continue", {})[0] == 403 and call("/pause-all", {"paused": False})[0] == 403
    assert call(f"/{made['id']}/pause", {})[0] == 200 and call("/pause-all", {"paused": True})[0] == 200
    assert call(f"/{made['id']}/remove", {})[1]["items"] == []


def test_a_client_who_stopped_every_reminder_is_not_reminded_by_email(send_world: SendWorld) -> None:  # noqa: F811
    due = today() + timedelta(days=10)
    made = call("", request(emailed(send_world, due), due))[1]
    # The client pressed Stop on their page for reminders in another app. The database shows this follow-up as paused.
    row = next(iter(send_world.tables.follow_ups.values()))
    send_world.tables.said_no.add(row["details"]["client_address"])
    assert (call("")[1]["items"][0]["status"], call("")[1]["items"][0]["reason"]) == ("paused", "stop")
    status, reply = call(f"/{made['id']}/continue", {})
    assert (status, reply["detail"]) == (409, "This client wants no reminders, so Vayad doesn’t email them either.")
    assert call(f"/{made['id']}/pause", {})[0] == 200 and call(f"/{made['id']}/remove", {})[1]["items"] == []


@pytest.mark.parametrize("missing", ["VAYAD_FOLLOW_UPS_ENABLED", "VAYAD_FOLLOW_UP_DATABASE_URL", "VAYAD_MAILBOXES_ENABLED"])
def test_everything_is_off_until_it_is_set_up(send_world: SendWorld, monkeypatch: pytest.MonkeyPatch, missing: str) -> None:  # noqa: F811
    due = today() + timedelta(days=10)
    box = emailed(send_world, due)
    monkeypatch.delenv(missing)
    status, listed = call("")
    assert status == 200 and not listed["available"] and listed["providers"] == []
    assert call("", request(box, due))[0] == 503


def test_gmail_reading_has_its_own_switch(send_world: SendWorld, monkeypatch: pytest.MonkeyPatch) -> None:  # noqa: F811
    monkeypatch.delenv("VAYAD_GMAIL_READING_ENABLED")
    assert set(call("")[1]["providers"]) == {"outlook", "yahoo", "icloud", "other"}


# ---- Accepting ------------------------------------------------------------------------------------

def test_google_is_asked_to_read_only_after_accepting(box_world: BoxWorld) -> None:  # noqa: F811
    assert READING["gmail"] not in begin(box_world)["scope"][0]
    status, reply = box_world.call("/gmail/authorize", {"follow_ups": VERSION})
    assert status == 200 and "gmail.readonly" in reply["authorization_url"]
    state = reply["authorization_url"].split("state=")[1].split("&")[0]
    box_world.tokens["scope"] = " ".join([*GMAIL_SCOPES, READING["gmail"]])
    status, box = box_world.call("/gmail/complete", {"code": "c", "state": state})
    assert status == 200 and box["reads_version"] == VERSION


def test_unticking_reading_at_google_connects_for_sending_only(box_world: BoxWorld) -> None:  # noqa: F811
    state = box_world.call("/gmail/authorize", {"follow_ups": VERSION})[1]["authorization_url"].split("state=")[1].split("&")[0]
    status, box = box_world.call("/gmail/complete", {"code": "c", "state": state})
    assert status == 200 and box["reads_version"] is None


def test_an_older_page_or_a_switched_off_provider_is_refused(box_world: BoxWorld, monkeypatch: pytest.MonkeyPatch) -> None:  # noqa: F811
    assert box_world.call("/gmail/authorize", {"follow_ups": "2020-01-01"})[0] == 409
    monkeypatch.delenv("VAYAD_GMAIL_READING_ENABLED")
    assert box_world.call("/gmail/authorize", {"follow_ups": VERSION})[0] == 503
    assert box_world.call("/outlook/authorize", {"follow_ups": VERSION})[0] == 200


class Inbox:
    def __init__(self) -> None:
        self.opened: list[tuple[MailboxProvider, PasswordAccess]] = []
        self.answer: Exception | None = None

    def check(self, provider: MailboxProvider, access: PasswordAccess) -> None:
        self.opened.append((provider, access))
        if self.answer:
            raise self.answer


@pytest.fixture
def inbox(monkeypatch: pytest.MonkeyPatch) -> Inbox:
    found = Inbox()
    monkeypatch.setattr(follow_ups, "check_reading", found.check)
    return found


def test_an_app_password_is_tried_for_reading_before_it_counts(box_world: BoxWorld, inbox: Inbox) -> None:  # noqa: F811
    box = box_world.call("/password", {"provider": "yahoo", "address": "studio@yahoo.com", "password": "abcd"})[1]
    path = f"/mailboxes/{box['id']}"
    inbox.answer = ReadRefused("no")
    assert call(path, {"version": VERSION})[0] == 422
    inbox.answer = ReadFailed("no")
    assert call(path, {"version": VERSION})[0] == 502 and box_world.call("")[1]["items"][0]["reads_version"] is None
    inbox.answer = None
    assert call(path, {"version": "2020-01-01"})[0] == 409
    status, accepted = call(path, {"version": VERSION})
    assert status == 200 and accepted["reads_version"] == VERSION and [name for name, _ in inbox.opened] == ["yahoo"] * 3
    assert call("/mailboxes/99999999-9999-4999-8999-999999999999", {"version": VERSION})[0] == 404


def test_another_mail_server_needs_its_address_for_reading(box_world: BoxWorld, inbox: Inbox) -> None:  # noqa: F811
    box = box_world.call("/password", {"provider": "other", "address": "a@studio.test", "password": "abcd",
                                       "server": {"host": "smtp.studio.test", "port": 465}})[1]
    path = f"/mailboxes/{box['id']}"
    assert call(path, {"version": VERSION})[0] == 422 and inbox.opened == []
    assert call(path, {"version": VERSION, "incoming": "http://bad"})[0] == 422
    assert call(path, {"version": VERSION, "incoming": "imap.studio.test"})[0] == 200
    access = box_world.access()
    assert isinstance(access, PasswordAccess) and access.incoming == "imap.studio.test" and access.password == "abcd"


def test_google_and_microsoft_are_accepted_through_their_own_sign_in(send_world: SendWorld, inbox: Inbox) -> None:  # noqa: F811
    box = send_world.connect("gmail")
    assert call(f"/mailboxes/{box}", {"version": VERSION})[0] == 409 and inbox.opened == []


def test_only_the_person_in_their_own_workspace(send_world: SendWorld) -> None:  # noqa: F811
    for user, expected in ((None, 401), (person(workspace=SUBJECT), 403), (person(session_id=None), 403)):
        send_world.user = user
        assert call("")[0] == call("/pause-all", {"paused": True})[0] == expected
    assert send_world.tables.calls == []


def test_the_database_is_the_last_word(send_world: SendWorld) -> None:  # noqa: F811
    send_world.tables.failure = psycopg.errors.InsufficientPrivilege("x")
    assert call("")[0] == 403
    send_world.tables.failure = psycopg.OperationalError("private host detail")
    status, reply = call("")
    assert status == 503 and "private" not in reply["detail"]

