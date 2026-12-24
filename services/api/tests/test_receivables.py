"""What clients still owe, across every client."""
from __future__ import annotations

from datetime import timedelta
from typing import Any

import pytest

from services.api.tests.test_client_profiles import TODAY, Database, db

__all__ = ["db"]

PATH = "/api/v1/personal/receivables"
NORTH = {"client_id": "cc000000-0000-4000-8000-000000000001", "client_name": "North Studio"}
RIVER = {"client_id": "cc000000-0000-4000-8000-000000000002", "client_name": "River Lane"}


def open_estimate(balance: str, days: int, client: dict[str, str] | None = None, currency: str = "PHP") -> dict[str, Any]:
    return {"due_date": str(TODAY + timedelta(days=days)), "currency": currency, "balance": balance,
            "client_id": None, "client_name": None} | (client or {})


def owed(db: Database, *rows: dict[str, Any]) -> Any:
    db.answers["read_open_estimates"] = list(rows)
    return db.call("GET", f"{PATH}?today={TODAY}")


def test_due_and_overdue_are_added_up_for_each_currency_and_client(db: Database) -> None:
    reply = owed(db, open_estimate("500.0000", -1, NORTH), open_estimate("250.50", 0, NORTH), open_estimate("1000", 9, RIVER),
                 open_estimate("70.00", -40, currency="USD"), open_estimate("900", 2, NORTH, "JPY"))
    assert reply.status_code == 200
    assert reply.json() == {
        "money": [
            {"currency": "PHP", "due": "1250.50", "overdue": "500.00", "due_count": 2, "overdue_count": 1},
            {"currency": "USD", "due": "0.00", "overdue": "70.00", "due_count": 0, "overdue_count": 1},
            {"currency": "JPY", "due": "900", "overdue": "0", "due_count": 1, "overdue_count": 0},
        ],
        "clients": [
            {"id": NORTH["client_id"], "name": "North Studio", "currency": "PHP", "due": "250.50", "overdue": "500.00"},
            {"id": None, "name": None, "currency": "USD", "due": "0.00", "overdue": "70.00"},
            {"id": RIVER["client_id"], "name": "River Lane", "currency": "PHP", "due": "1000.00", "overdue": "0.00"},
            {"id": NORTH["client_id"], "name": "North Studio", "currency": "JPY", "due": "900", "overdue": "0"},
        ]}
    assert reply.headers["cache-control"] == "no-store"


def test_nothing_owed_is_an_empty_answer(db: Database) -> None:
    assert owed(db).json() == {"money": [], "clients": []}


def test_long_lists_keep_the_full_totals(db: Database) -> None:
    clients = [{"client_id": f"cc000000-0000-4000-8000-{n:012}", "client_name": f"Client {n}"} for n in range(120)]
    reply = owed(db, *(open_estimate("1.00", 3, client) for client in clients)).json()
    assert reply["money"][0]["due"] == "120.00" and reply["money"][0]["due_count"] == 120
    assert len(reply["clients"]) == 50


def test_only_the_signed_in_owner_with_a_plan_can_ask(db: Database, monkeypatch: pytest.MonkeyPatch) -> None:
    assert db.call("GET", f"{PATH}?today={TODAY}", signed="out").status_code == 401
    assert db.call("GET", f"{PATH}?today={TODAY - timedelta(days=3)}").status_code == 422
    assert db.calls == []
    monkeypatch.delenv("VAYAD_COMPLETE_DRAFTS_ENABLED")
    assert db.call("GET", f"{PATH}?today={TODAY}").status_code == 503
