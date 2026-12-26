"""Reminders a person sends themselves: which one is ready, and who may change a plan."""
from __future__ import annotations

from datetime import timedelta
from typing import Any
from unittest.mock import Mock

import pytest
from psycopg.errors import ObjectNotInPrerequisiteState

from services.api.tests.test_client_profiles import TODAY, Database, db

__all__ = ["db"]

PATH = "/api/v1/personal/messages"
PLAN, ESTIMATE = "ee000000-0000-4000-8000-000000000001", "cd000000-0000-4000-8000-000000000001"
CLIENT = {"id": "cc000000-0000-4000-8000-000000000001", "name": "North Studio", "email": "pay@north.test", "phone": "+639000000001",
          "messenger": "", "instagram": "", "telegram": "", "channel": "whatsapp", "opted_out": False}


def step(position: int, days: int, status: str = "planned") -> dict[str, Any]:
    return {"position": position, "send_on": str(TODAY + timedelta(days=days)), "channel": "whatsapp", "words": f"Reminder {position}",
            "status": status, "settled_at": None if status == "planned" else "2026-12-20T01:02:03+00:00"}


def plan(*steps: dict[str, Any], **values: Any) -> dict[str, Any]:
    return {"id": PLAN, "estimate_id": ESTIMATE, "status": "active", "time_zone": "Asia/Manila", "number": "EST-7", "due_date": str(TODAY),
            "currency": "PHP", "balance": "1200.0000", "archived": False, "client": CLIENT, "steps": list(steps)} | values


def listed(db: Database, *plans: dict[str, Any]) -> Any:
    db.answers["list_message_plans"] = list(plans)
    return db.call("GET", f"{PATH}?today={TODAY}")


def new(**values: Any) -> dict[str, Any]:
    return {"id": PLAN, "estimate_id": ESTIMATE, "time_zone": "Asia/Manila",
            "steps": [{"send_on": str(TODAY + timedelta(days=days)), "channel": "viber", "words": "Hi"} for days in (0, 7)]} | values


def test_the_newest_message_whose_day_has_come_is_ready(db: Database) -> None:
    reply = listed(db, plan(step(1, -9), step(2, -1), step(3, 5)))
    assert reply.status_code == 200
    [found] = reply.json()
    assert (found["ready"], found["state"], found["balance"], found["client"]["phone"]) == (2, "running", "1200.00", "+639000000001")
    assert listed(db, plan(step(1, 0))).json()[0]["ready"] == 1
    assert listed(db, plan(step(1, -9, "sent"), step(2, 1))).json()[0]["ready"] is None


@pytest.mark.parametrize(("values", "state"), [
    ({"status": "paused"}, "paused"), ({"status": "finished"}, "finished"), ({"balance": "0"}, "paid"), ({"archived": True}, "archived"),
    ({"client": CLIENT | {"opted_out": True}}, "opted_out"), ({"balance": "0", "status": "paused"}, "paid")])
def test_nothing_is_ready_when_a_reminder_would_be_wrong(db: Database, values: dict[str, Any], state: str) -> None:
    [found] = listed(db, plan(step(1, -1), **values)).json()
    assert (found["ready"], found["state"]) == (None, state)


def test_a_client_outside_the_directory_has_no_details(db: Database) -> None:
    [found] = listed(db, plan(step(1, 0), client=None)).json()
    assert found["client"] is None and found["ready"] == 1


def test_a_plan_is_kept_as_it_was_written(db: Database) -> None:
    db.answers |= {"start_message_plan": "saved", "list_message_plans": [plan(step(1, 0))]}
    assert db.call("POST", f"{PATH}?today={TODAY}", new()).status_code == 200
    name, values = db.calls[0]
    assert name == "start_message_plan" and [str(value) for value in values[:3]] == [PLAN, ESTIMATE, "Asia/Manila"]
    assert values[3].obj == new()["steps"]


@pytest.mark.parametrize(("answer", "status"), [("missing", 404), ("running", 409), ("settled", 409), ("full", 409)])
def test_the_reason_a_plan_cannot_start_is_told(db: Database, answer: str, status: int) -> None:
    db.answers["start_message_plan"] = answer
    reply = db.call("POST", f"{PATH}?today={TODAY}", new())
    assert reply.status_code == status and reply.json()["detail"]


def test_wrong_plans_never_reach_the_database(db: Database) -> None:
    first = new()["steps"][0]
    for steps in ([], [first, first], [first | {"channel": "fax"}], [first | {"words": " "}], [first | {"words": "a" * 501}],
                  [first | {"send_on": str(TODAY - timedelta(days=1))}], [first | {"send_on": str(TODAY + timedelta(days=731))}],
                  [first | {"send_on": str(TODAY + timedelta(days=n))} for n in range(13)]):
        assert db.call("POST", f"{PATH}?today={TODAY}", new(steps=steps)).status_code == 422, steps
    assert db.call("POST", f"{PATH}?today={TODAY}", new(time_zone="Mars/Base")).status_code == 422
    assert db.calls == []


def test_twelve_long_messages_in_any_alphabet_fit(db: Database) -> None:
    db.answers |= {"start_message_plan": "saved", "list_message_plans": []}
    steps = [{"send_on": str(TODAY + timedelta(days=n)), "channel": "sms", "words": "ข" * 500} for n in range(12)]
    assert db.call("POST", f"{PATH}?today={TODAY}", new(steps=steps)).status_code == 200


def test_a_person_says_what_they_did(db: Database) -> None:
    db.answers |= {"settle_message": True, "change_message_plan": True, "list_message_plans": []}
    assert db.call("POST", f"{PATH}/{PLAN}/steps/2?today={TODAY}", {"channel": "sms", "sent": True}).json() == []
    assert db.calls[0][0] == "settle_message" and db.calls[0][1][1:] == (2, "sms", True)
    for action in ("pause", "continue", "remove"):
        assert db.call("POST", f"{PATH}/{PLAN}/{action}?today={TODAY}", {}).status_code == 200
    assert db.call("POST", f"{PATH}/{PLAN}/send?today={TODAY}", {}).status_code == 422
    assert db.call("POST", f"{PATH}/{PLAN}/steps/13?today={TODAY}", {"channel": "sms", "sent": True}).status_code == 404
    db.answers |= {"settle_message": False, "change_message_plan": False}
    assert db.call("POST", f"{PATH}/{PLAN}/steps/2?today={TODAY}", {"channel": "sms", "sent": True}).status_code == 404
    assert db.call("POST", f"{PATH}/{PLAN}/pause?today={TODAY}", {}).status_code == 404


def test_nothing_starts_while_the_account_is_being_deleted(db: Database, monkeypatch: pytest.MonkeyPatch) -> None:
    def refuse(sql: str, params: tuple[Any, ...]) -> Any:
        if "start_message_plan" in sql or "change_message_plan" in sql:
            raise ObjectNotInPrerequisiteState("private database detail")
        return Mock(fetchone=Mock(return_value=([],)))
    monkeypatch.setattr(db, "execute", refuse)
    for path, body in ((f"{PATH}?today={TODAY}", new()), (f"{PATH}/{PLAN}/continue?today={TODAY}", {})):
        reply = db.call("POST", path, body)
        assert (reply.status_code, reply.json()) == (409, {"detail": "Reminders wait because you asked us to delete your account"})


OLD = "ee000000-0000-4000-8000-000000000009"


@pytest.mark.parametrize(("steps", "status", "expected"), [
    ([step(1, -1), step(2, 6)], "active", [("change_message_plan", OLD, "remove"), ("start_message_plan", PLAN)]),
    # Closed as skipped, because it was never sent. The older one before it closes with it.
    ([step(1, -9, "sent"), step(2, -1), step(3, 6)], "active", [("settle_message", OLD, 3, "whatsapp", False), ("start_message_plan", PLAN)]),
    ([step(1, -1), step(2, 6)], "paused",
     [("change_message_plan", OLD, "remove"), ("start_message_plan", PLAN), ("change_message_plan", PLAN, "pause")])])
def test_a_new_plan_takes_over_what_was_not_sent(db: Database, steps: list[dict[str, Any]], status: str, expected: list[tuple[object, ...]]) -> None:
    db.answers |= {"start_message_plan": "saved", "settle_message": True, "change_message_plan": True, "list_message_plans": [plan(*steps, id=OLD, status=status)]}
    assert db.call("POST", f"{PATH}?today={TODAY}", new(replaces=OLD)).status_code == 200
    done = [(name, str(values[0]), *(values[1:] if name != "start_message_plan" else ())) for name, values in db.calls if name != "list_message_plans"]
    assert done == expected


def test_taking_over_twice_changes_nothing_more(db: Database) -> None:
    db.answers |= {"start_message_plan": "saved", "list_message_plans": [plan(step(1, 0)), plan(step(1, -9, "sent"), id=OLD, status="finished")]}
    assert db.call("POST", f"{PATH}?today={TODAY}", new(replaces=OLD)).status_code == 200
    assert [name for name, _ in db.calls] == ["list_message_plans", "start_message_plan", "list_message_plans"]


@pytest.mark.parametrize("found", [[], [plan(step(1, -9, "sent"), id=OLD, status="finished")],
                                   [plan(step(1, 6), id=OLD, estimate_id="cd000000-0000-4000-8000-000000000002")]])
def test_only_a_running_plan_of_the_same_invoice_is_taken_over(db: Database, found: list[dict[str, Any]]) -> None:
    db.answers["list_message_plans"] = found
    assert db.call("POST", f"{PATH}?today={TODAY}", new(replaces=OLD)).status_code == 404
    assert [name for name, _ in db.calls] == ["list_message_plans"]


def test_only_the_signed_in_owner_with_a_plan_can_ask(db: Database, monkeypatch: pytest.MonkeyPatch) -> None:
    for method, path in (("GET", PATH), ("POST", PATH), ("POST", f"{PATH}/{PLAN}/pause"), ("POST", f"{PATH}/{PLAN}/steps/1")):
        assert db.call(method, f"{path}?today={TODAY}", None if method == "GET" else {}, signed="out").status_code == 401, path
    assert db.calls == []
    monkeypatch.delenv("VAYAD_COMPLETE_DRAFTS_ENABLED")
    assert db.call("GET", f"{PATH}?today={TODAY}").status_code == 503
