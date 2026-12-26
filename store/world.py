"""The made-up business that every store picture shows. Nobody here is real.

Dates are written relative to today, so new pictures never look out of date.
Run `python3 store/world.py` to print the replies that the capture tools serve instead of Vayad's own service.
"""
import json
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RIVER, DIRK, KAPE, HAVEN = (f"cc000000-0000-4000-8000-00000000000{n}" for n in range(1, 5))

INVOICE_TERMS = 14  # Days from the invoice to its due date
RULE_DIGEST = "0c48ca8d15bef73309fc08fb25b71139fe2d6fc2fa1591e40f7b2f1c7efbfbfb"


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
        return {"id": estimate(n), "root_id": estimate(n), "number": f"EST-{n}", "issue_date": day(issued), "due_date": day(due),
                "currency": "PHP", "total": total, "balance": balance, "state": state}

    def event(kind: str, when: int, n: int, amount: str | None = None) -> dict[str, str | None]:
        paid = kind == "payment"
        return {"kind": kind, "at": at(when), "label": f"EST-{n}", "currency": "PHP" if amount else None, "amount": amount,
                "paid_on": day(when) if paid else None, "payment_id": estimate(900 + n) if paid else None}

    def step(name: str, offset: int, then: str) -> dict[str, object]:
        unpaid = {"all": [{"fact": "payment_status", "any_of": ["unpaid", "partially_paid"]},
                          *({"fact": fact, "equals": False} for fact in
                            ("reply_observed", "disputed", "payment_pending", "proof_pending"))]}
        late = {"profile_checkpoint": offset} if offset > 0 else {}
        return {"name": name, "schedule": {"anchor": "due_date", "offset_days": offset, "local_time": "09:00"},
                "clauses": [{"when": unpaid, "then": then}], "otherwise": "record_activity", **late}

    # Number, client, days ago, total, and the lines that add up to it.
    drafts: list[tuple[int, str, int, str, list[tuple[str, str]]]] = [
        (104, "Dirk", 0, "10000.00", [("3", "1500.00"), ("2", "1750.00"), ("1", "2000.00")]),
        (103, "River Lane Studio", -2, "6000.00", [("4", "1500.00")]),
        (106, "Haven Interiors", -4, "12400.00", [("1", "8400.00"), ("2", "2000.00")])]
    saved = [{"id": estimate(n), "created_at": at(when), "currency": "PHP", "archive": [],
              "items": [{"quantity": quantity, "unit_price": price} for quantity, price in lines]}
             for n, _, when, _, lines in drafts]
    words = [{"draft_id": estimate(n), "client": client, "number": f"EST-{n}", "total": total} for n, client, _, total, _ in drafts]

    # The same plan and dates that Vayad's service works out. test_store_world.py compares them.
    steps = [step("Courtesy reminder", -3, "send_invoice"), step("Collection attempt 1", 0, "send_due_notice"),
             step("Collection attempt 2", 7, "send_reminder"), step("Collection attempt 3", 30, "send_final_notice")]
    rule = {"name": "Group Invoice Collection", "timezone": "Asia/Manila", "steps": steps,
            "policy": {"max_sends": 4, "min_spacing_hours": 20, "quiet_hours": None, "business_days_only": False,
                       "missed_run_grace_hours": 6, "acknowledge_payment": False, "include_owner_email": True,
                       "include_owner_phone": False, "include_payment_link": True}}
    dates = [day(INVOICE_TERMS + offset) for offset in (-3, 0, 7, 30)]
    schedule = [{"step_index": at, "step_name": each["name"], "local": f"{when}T09:00:00+08:00",
                 "utc": f"{when}T01:00:00+00:00", "note": ""} for at, (each, when) in enumerate(zip(steps, dates, strict=True))]

    collection = json.loads((ROOT / "contracts/templates/premium-collection.json").read_text())
    return {
        "/api/v1/capabilities": {"verified_identity": True, "premium_designs": True},
        "/api/v1/personal/receivables": {
            "money": [{"currency": "PHP", "due": "30900.00", "overdue": "4500.00", "due_count": 4, "overdue_count": 1}],
            "clients": [owes(RIVER, "River Lane Studio", "6000.00", "4500.00"), owes(HAVEN, "Haven Interiors", "12400.00"),
                        owes(DIRK, "Dirk", "10000.00"), owes(KAPE, "Kape Norte", "2500.00")]},
        "/api/v1/personal/receivables/alerts": {
            "alerts": [alert(102, "overdue", RIVER, "River Lane Studio", "4500.00", -5),
                       alert(104, "due_today", DIRK, "Dirk", "10000.00", 0),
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
        "/api/v1/automation/group-collection/template": rule,
        "/api/v1/automation/preview": {"digest": RULE_DIGEST, "occurrences": schedule},
        "/api/v1/designs/collection": {"designs": list(collection.values())},
        "/rest/v1/workspace_clients": [
            {"id": HAVEN, "name": "Haven Interiors", "email": "hello@haven.example"},
            {"id": KAPE, "name": "Kape Norte", "email": "orders@kapenorte.example"},
            {"id": DIRK, "name": "Dirk", "email": "dirk@example.com"},
            {"id": RIVER, "name": "River Lane Studio", "email": "accounts@riverlane.example"}],
        # The one client whose page is pictured, with every way to reach them.
        "/rest/v1/workspace_clients?select=id,name,email,phone,messenger,instagram,telegram,channel,opted_out": [
            {"id": RIVER, "name": "River Lane Studio", "email": "accounts@riverlane.example", "phone": "", "messenger": "",
             "instagram": "", "telegram": "", "channel": "email", "opted_out": False}],
        "/api/v1/personal/messages": [],
        "/rest/v1/recurring_draft_rules": [],
        "/rest/v1/recurring_draft_runs": [],
        "/rest/v1/rpc/recurring_drafts_worker_available": False,
        "/rest/v1/business_profiles": [{"profile": {"use": "business", "name": "NasrinAI Software Development", "category": "technology"}}],
        "/rest/v1/invoice_drafts": saved,
        # One table answers three questions: the words of each draft, which are complete, and which have a newer version.
        "/rest/v1/invoice_draft_snapshots": words,
        "/rest/v1/invoice_draft_snapshots?select=draft_id": [{"draft_id": row["draft_id"]} for row in words],
        "/rest/v1/invoice_draft_snapshots?select=previous_draft_id": [],
    }


if __name__ == "__main__":
    print(json.dumps(replies(date.today()), ensure_ascii=False))
