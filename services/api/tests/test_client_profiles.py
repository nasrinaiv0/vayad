"""One client's page: estimates, recorded payments and their default design."""
from __future__ import annotations

from collections.abc import Iterator
from contextlib import nullcontext
from datetime import UTC, date, datetime, timedelta
from typing import Any
from unittest.mock import Mock

import pytest
from fastapi.testclient import TestClient
from starlette.datastructures import State

from services.api import auth, personal_drafts
from services.api.design_backgrounds import MAX_BACKGROUND_CHARS
from services.api.designs import DesignBrief, built_in
from services.api.main import app
from services.api.tests.test_domain_security import WORKSPACE_ID, _keys, token

CLIENT = "cc000000-0000-4000-8000-000000000001"
PATH = f"/api/v1/personal/clients/{CLIENT}"
PAYMENT = "ce000000-0000-4000-8000-000000000001"
TODAY = datetime.now(UTC).date()


def estimate(n: int, **values: Any) -> dict[str, Any]:
    return {"id": f"cd000000-0000-4000-8000-{n:012}", "root_id": f"cd000000-0000-4000-8000-{n:012}", "number": f"EST-{n}",
            "issue_date": str(TODAY - timedelta(days=30)), "due_date": str(TODAY + timedelta(days=5)), "currency": "PHP",
            "total": "1000.00", "paid": "0", "saved_at": f"2026-12-0{n}T01:02:03.456+00:00", "revisions": 1, "archived": False} | values


class Database:
    """Answers the private functions the way the SQL test proves they behave."""

    def __init__(self, headers: dict[str, str]) -> None:
        self.headers = headers
        self.calls: list[tuple[str, tuple[Any, ...]]] = []
        self.profile: dict[str, Any] | None = {
            "client": {"id": CLIENT, "name": "North Studio", "email": "pay@north.test"}, "design": None,
            "estimates": [], "payments": [], "reminders": []}
        self.answers: dict[str, Any] = {"save_client_design": True, "record_payment": "saved", "remove_payment": True}

    def execute(self, sql: str, params: tuple[Any, ...]) -> Mock:
        name = sql.split("vayad_private.")[1].split("(")[0]
        self.calls.append((name, params[3:]))
        value = self.profile if name == "read_client_profile" else self.answers[name]
        return Mock(fetchone=Mock(return_value=(value,)))

    def call(self, method: str, path: str, body: object = None, **headers: str) -> Any:
        client = TestClient(app, base_url="https://localhost")
        chosen = {} if headers == {"signed": "out"} else self.headers | headers
        return client.request(method, path, headers=chosen, json=body)

    def read(self, today: date = TODAY) -> Any:
        return self.call("GET", f"{PATH}?today={today}")

    def pay(self, **values: object) -> Any:
        return self.call("POST", f"{PATH}/payments?today={TODAY}",
                         {"id": PAYMENT, "estimate_id": estimate(1)["id"], "amount": "250.50", "paid_on": str(TODAY)} | values)


@pytest.fixture
def db(monkeypatch: pytest.MonkeyPatch) -> Iterator[Database]:
    private, config = _keys()
    resolver = Mock(spec=auth.MembershipResolver)
    resolver.resolve.return_value = auth.Membership("owner", True)
    monkeypatch.setattr(app, "state", State({"jwt_config": config, "membership_resolver": resolver}))
    monkeypatch.setenv("VAYAD_COMPLETE_DRAFTS_ENABLED", "1")
    monkeypatch.setenv("VAYAD_DRAFT_DATABASE_URL", "postgresql://vayad_draft_login@db.example/vayad")
    database = Database({"Authorization": "Bearer " + token(private), "X-Vayad-Workspace": "personal"})
    monkeypatch.setattr(personal_drafts, "draft_database", Mock(return_value=nullcontext(database)))
    yield database


def test_only_the_signed_in_owner_can_open_a_client(db: Database, monkeypatch: pytest.MonkeyPatch) -> None:
    assert db.call("GET", f"{PATH}?today={TODAY}", signed="out").status_code == 401
    assert db.call("GET", f"{PATH}?today={TODAY}", **{"X-Vayad-Workspace": WORKSPACE_ID}).status_code == 403
    db.profile = None
    assert db.read().status_code == 404
    monkeypatch.delenv("VAYAD_COMPLETE_DRAFTS_ENABLED")
    assert db.read().status_code == 503


def test_money_is_added_up_exactly_for_each_currency(db: Database) -> None:
    assert db.profile
    late = str(TODAY - timedelta(days=1))
    db.profile["estimates"] = [
        estimate(5, total="0.10", paid="0"), estimate(4, total="0.20", paid="0.0000"),
        estimate(3, total="500.00", paid="200.0000", due_date=late), estimate(2, total="300.00", paid="300.0000", due_date=late),
        estimate(1, total="900", currency="JPY", due_date=str(TODAY)),
    ]
    body = db.read().json()
    assert body["money"] == [
        {"currency": "PHP", "collected": "500.00", "due": "0.30", "overdue": "300.00"},
        {"currency": "JPY", "collected": "0", "due": "900", "overdue": "0"},
    ]
    assert [(e["number"], e["state"], e["balance"]) for e in body["estimates"]] == [
        ("EST-5", "due", "0.10"), ("EST-4", "due", "0.20"), ("EST-3", "overdue", "300.00"), ("EST-2", "paid", "0.00"), ("EST-1", "due", "900")]


def test_an_estimate_is_overdue_only_after_its_due_day_and_never_when_archived_or_empty(db: Database) -> None:
    assert db.profile
    db.profile["estimates"] = [
        estimate(4, due_date=str(TODAY), paid="1.0000"), estimate(3, total="0.00"),
        estimate(2, due_date="2026-01-01", archived=True, paid="40.0000"), estimate(1, total="10.00", paid="25.0000"),
    ]
    body = db.read().json()
    assert [e["state"] for e in body["estimates"]] == ["partly_paid", "nothing_to_pay", "archived", "paid"]
    assert [e["root_id"] for e in body["estimates"]] == [e["root_id"] for e in db.profile["estimates"]]
    assert body["money"] == [{"currency": "PHP", "collected": "66.00", "due": "999.00", "overdue": "0.00"}]
    assert body["estimates"][3]["balance"] == "0.00"
    # The person's own calendar day decides, one day either side of the server's.
    assert db.read(TODAY + timedelta(days=1)).json()["money"][0]["overdue"] == "999.00"
    assert db.read(TODAY + timedelta(days=2)).status_code == 422
    assert db.call("GET", PATH).status_code == 422


def test_activity_lists_what_happened_newest_first_without_private_ids(db: Database) -> None:
    assert db.profile
    first = estimate(1, number=None, revisions=3)
    db.profile["estimates"] = [first]
    db.profile["payments"] = [{"id": PAYMENT, "root_id": first["root_id"], "amount": "400.0000", "paid_on": str(TODAY),
                               "recorded_at": "2026-12-03T01:00:00+00:00"}]
    db.profile["reminders"] = [{"label": "EST-1", "sent_at": "2026-12-02T01:00:00+00:00"}]
    activity = db.read().json()["activity"]
    assert [(a["kind"], a["label"], a["amount"]) for a in activity] == [
        ("payment", "Estimate", "400.00"), ("reminder", "EST-1", None), ("updated", "Estimate", "1000.00")]
    assert activity[0]["payment_id"] == PAYMENT and activity[0]["paid_on"] == str(TODAY)
    assert not any("root_id" in event for event in activity)


def test_long_histories_are_counted_in_full_and_listed_in_part(db: Database) -> None:
    assert db.profile
    db.profile["estimates"] = [estimate(1, id=f"cd000000-0000-4000-8000-{n:012}", total="1.00") for n in range(80)]
    body = db.read().json()
    assert (body["estimate_count"], len(body["estimates"]), body["money"][0]["due"]) == (80, 50, "80.00")
    assert len(body["activity"]) == 50


def test_a_payment_is_recorded_against_this_clients_estimate(db: Database) -> None:
    assert db.profile
    db.profile["estimates"] = [estimate(1)]
    answer = db.pay()
    assert answer.status_code == 200 and answer.json()["name"] == "North Studio"
    name, params = db.calls[1]
    assert name == "record_payment" and [str(p) for p in params] == [PAYMENT, estimate(1)["id"], "250.50", str(TODAY)]
    # Another client's estimate, or one that no longer exists, is refused before anything is written.
    db.calls.clear()
    assert db.pay(estimate_id=estimate(2)["id"]).status_code == 404
    assert [c[0] for c in db.calls] == ["read_client_profile"]


@pytest.mark.parametrize("values", [
    {"amount": "0"}, {"amount": "0.00"}, {"amount": "-1"}, {"amount": "1e3"}, {"amount": "NaN"}, {"amount": 5}, {"amount": "1.001"},
    {"amount": ""}, {"paid_on": str(TODAY + timedelta(days=1))}, {"paid_on": "1999-12-31"}, {"note": "extra"},
])
def test_an_impossible_payment_is_refused(db: Database, values: dict[str, object]) -> None:
    assert db.profile
    db.profile["estimates"] = [estimate(1)]
    assert db.pay(**values).status_code == 422
    assert "record_payment" not in [c[0] for c in db.calls]


@pytest.mark.parametrize(("answer", "status", "words"), [
    ("too_much", 409, "more than"), ("stale", 409, "changed"), ("conflict", 409, "changed"), ("missing", 404, "estimate")])
def test_a_refused_payment_says_why(db: Database, answer: str, status: int, words: str) -> None:
    assert db.profile
    db.profile["estimates"] = [estimate(1)]
    db.answers["record_payment"] = answer
    result = db.pay()
    assert result.status_code == status and words in result.json()["detail"].lower()


def test_a_recorded_payment_can_be_removed(db: Database) -> None:
    assert db.call("DELETE", f"{PATH}/payments/{PAYMENT}?today={TODAY}").status_code == 200
    assert db.calls[0][0] == "remove_payment"
    # Removing it twice is not an error: the page shows the result.
    db.answers["remove_payment"] = False
    assert db.call("DELETE", f"{PATH}/payments/{PAYMENT}?today={TODAY}").status_code == 200


def test_a_design_is_kept_for_the_client(db: Database) -> None:
    spec = built_in(DesignBrief(use="personal", category="personal", palette_hint=[], count=3))[0].model_dump(mode="json")
    assert db.call("POST", f"{PATH}/design", {"design": spec, "background": None}).status_code == 204
    name, params = db.calls[0]
    assert name == "save_client_design" and params[1].obj["design"]["name"] == spec["name"]
    assert db.call("POST", f"{PATH}/design", {"design": None}).status_code == 204
    db.answers["save_client_design"] = False
    assert db.call("POST", f"{PATH}/design", {"design": None}).status_code == 404
    assert db.call("POST", f"{PATH}/design", {"design": None, "background": "data:image/webp;base64,AAAA"}).status_code == 422
    assert db.profile
    db.profile["design"] = {"design": spec, "background": None}
    assert db.read().json()["design"]["design"]["name"] == spec["name"]


def test_saving_an_estimate_names_the_client_who_gets_the_design(db: Database) -> None:
    db.answers["save_named_client_design"] = {"id": CLIENT, "name": "North Studio", "created": False}
    body = {"client_name": " North Studio ", "client_email": "pay@north.test", "design": {"design": None}}
    assert db.call("POST", "/api/v1/personal/clients/design", body).json() == {"id": CLIENT, "name": "North Studio", "created": False}
    assert db.calls[0][1][1:3] == ("North Studio", "pay@north.test")
    for bad in ({"client_name": "   "}, {"client_name": "a\nb"}, {"client_name": "x" * 121}, {"client_email": "a\nb"}):
        assert db.call("POST", "/api/v1/personal/clients/design", body | bad).status_code == 422


def test_a_design_with_a_picture_fits_the_request_limit(db: Database) -> None:
    large = {"design": None, "background": "x" * MAX_BACKGROUND_CHARS}
    assert db.call("POST", f"{PATH}/design", large).status_code == 422  # read in full, then refused for its content
    assert db.call("POST", f"{PATH}/design", large | {"background": "x" * 400_000}).status_code == 413


def test_a_premium_design_needs_the_plan(db: Database, monkeypatch: pytest.MonkeyPatch) -> None:
    resolver = Mock(spec=auth.MembershipResolver)
    resolver.resolve.return_value = auth.Membership("owner", False)
    monkeypatch.setattr(app.state, "membership_resolver", resolver)
    spec = built_in(DesignBrief(use="personal", category="personal", palette_hint=[], count=3))[0].model_dump(mode="json")
    assert db.call("POST", f"{PATH}/design", {"design": spec}).status_code == 403
    assert not db.calls
