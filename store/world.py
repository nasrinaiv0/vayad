"""The made-up business that every store picture shows. Nobody here is real.

Dates are written relative to today, so new pictures never look out of date.
Run `python3 store/world.py` to print the replies that the capture tools serve instead of Vayad's own service.
"""
import json
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RIVER, MARIA, KAPE, HAVEN = (f"cc000000-0000-4000-8000-00000000000{n}" for n in range(1, 5))


def estimate(n: int) -> str:
    return f"cd000000-0000-4000-8000-{n:012d}"


def replies(today: date) -> dict[str, object]:
    def day(offset: int) -> str:
        return (today + timedelta(days=offset)).isoformat()

    def at(offset: int) -> str:
        return day(offset) + "T02:00:00Z"

    def owes(client: str, name: str, due: str, overdue: str = "0.00") -> dict[str, str]:
        return {"id": client, "name": name, "currency": "PHP", "due": due, "overdue": overdue}

    def alert(n: int, kind: str, client: str, name: str, balance: str, due: int) -> dict[str, str]:
        return {"estimate_id": estimate(n), "kind": kind, "client_id": client, "client_name": name,
                "number": f"EST-{n}", "currency": "PHP", "balance": balance, "due_date": day(due)}

    def record(n: int, issued: int, due: int, total: str, balance: str, state: str) -> dict[str, str]:
        return {"id": estimate(n), "number": f"EST-{n}", "issue_date": day(issued), "due_date": day(due),
                "currency": "PHP", "total": total, "balance": balance, "state": state}

    def event(kind: str, when: int, n: int, amount: str | None = None) -> dict[str, str | None]:
        paid = kind == "payment"
        return {"kind": kind, "at": at(when), "label": f"EST-{n}", "currency": "PHP" if amount else None, "amount": amount,
                "paid_on": day(when) if paid else None, "payment_id": estimate(900 + n) if paid else None}

    collection = json.loads((ROOT / "contracts/templates/premium-collection.json").read_text())
    return {
        "/api/v1/capabilities": {"verified_identity": True, "premium_designs": True},
        "/api/v1/personal/receivables": {
            "money": [{"currency": "PHP", "due": "30900.00", "overdue": "4500.00", "due_count": 4, "overdue_count": 1}],
            "clients": [owes(RIVER, "River Lane Studio", "6000.00", "4500.00"), owes(HAVEN, "Haven Interiors", "12400.00"),
                        owes(MARIA, "Maria Santos", "10000.00"), owes(KAPE, "Kape Norte", "2500.00")]},
        "/api/v1/personal/receivables/alerts": {
            "alerts": [alert(102, "overdue", RIVER, "River Lane Studio", "4500.00", -5),
                       alert(104, "due_today", MARIA, "Maria Santos", "10000.00", 0),
                       alert(105, "due_soon", KAPE, "Kape Norte", "2500.00", 2)], "more": 0},
        "/api/v1/personal/summary": {
            "starts_at": at(-30), "as_of": at(0), "personal_client_count": 4,
            "currencies": [{"currency": "PHP", "complete_count": 9, "legacy_count": 0, "provisional_total": "62400.00"}]},
        "/api/v1/personal/clients/" + RIVER: {
            "id": RIVER, "name": "River Lane Studio", "email": "accounts@riverlane.example", "design": None, "estimate_count": 3,
            "money": [{"currency": "PHP", "collected": "12000.00", "due": "6000.00", "overdue": "4500.00"}],
            "estimates": [record(103, -2, 12, "6000.00", "6000.00", "due"), record(102, -35, -5, "9000.00", "4500.00", "overdue"),
                          record(98, -60, -30, "7500.00", "0.00", "paid")],
            "activity": [event("saved", -2, 103, "6000.00"), event("payment", -3, 102, "4500.00"),
                         event("payment", -31, 98, "7500.00"), event("saved", -35, 102, "9000.00")]},
        "/api/v1/draft/invoice-totals": {
            "currency": "PHP", "subtotal": "10000.00", "discount_total": "0.00", "taxable_total": "10000.00", "tax_total": "0.00",
            "total": "10000.00", "kind": "provisional",
            "lines": [{"gross": amount, "discount": "0.00", "net": amount, "tax": "0.00", "total": amount}
                      for amount in ("4500.00", "3500.00", "2000.00")]},
        "/api/v1/designs/collection": {"designs": list(collection.values())},
        "/rest/v1/workspace_clients": [
            {"id": HAVEN, "name": "Haven Interiors", "email": "hello@haven.example"},
            {"id": KAPE, "name": "Kape Norte", "email": "orders@kapenorte.example"},
            {"id": MARIA, "name": "Maria Santos", "email": "maria@example.com"},
            {"id": RIVER, "name": "River Lane Studio", "email": "accounts@riverlane.example"}],
    }


if __name__ == "__main__":
    print(json.dumps(replies(date.today()), ensure_ascii=False))
