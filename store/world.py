"""The made-up business that every store picture shows. Nobody here is real.

Dates are written relative to today, so new pictures never look out of date.
Run `python3 store/world.py` to print the replies that the capture tools serve instead of Vayad's own service.
"""
import json
from datetime import date, timedelta
from pathlib import Path
from typing import NamedTuple

ROOT = Path(__file__).resolve().parents[1]
RIVER, DIRK, KAPE, HAVEN = (f"cc000000-0000-4000-8000-00000000000{n}" for n in range(1, 5))

INVOICE_TERMS = 14  # Days from the invoice to its due date
RULE_DIGEST = "0c48ca8d15bef73309fc08fb25b71139fe2d6fc2fa1591e40f7b2f1c7efbfbfb"
NAMES = {RIVER: "River Lane Studio", DIRK: "Dirk", KAPE: "Kape Norte", HAVEN: "Haven Interiors"}


class Invoice(NamedTuple):
    """Days are counted from today. A line is a quantity and a price."""
    n: int
    client: str
    issued: int
    due: int
    lines: list[tuple[int, int]]
    paid: int = 0

    @property
    def total(self) -> int:
        return sum(quantity * price for quantity, price in self.lines)

    @property
    def balance(self) -> int:
        return self.total - self.paid

    @property
    def number(self) -> str:
        return f"INV-{self.n:04d}"

    @property
    def state(self) -> str:
        if not self.balance:
            return "paid"
        return "overdue" if self.due < 0 else "partly_paid" if self.paid else "due"


# Newest first, like the list in the app. The invoice being written in the pictures is the next one, INV-0104.
INVOICES = [
    Invoice(103, RIVER, -2, 12, [(4, 1500)]),
    Invoice(102, HAVEN, -4, 26, [(1, 8400), (2, 2000)]),
    Invoice(101, KAPE, -12, 2, [(1, 2500)]),
    Invoice(100, DIRK, -14, 0, [(3, 1500), (2, 2000)]),
    Invoice(99, RIVER, -35, -5, [(6, 1500)], paid=4500),
    Invoice(98, RIVER, -60, -30, [(5, 1500)], paid=7500)]
OPEN = [invoice for invoice in INVOICES if invoice.balance]
LATE = [invoice for invoice in OPEN if invoice.due < 0]
IN_TIME = [invoice for invoice in OPEN if invoice.due >= 0]


def key(n: int) -> str:
    return f"cd000000-0000-4000-8000-{n:012d}"


def pesos(amount: int) -> str:
    return f"{amount}.00"


def owed(invoices: list[Invoice], client: str | None = None) -> str:
    return pesos(sum(invoice.balance for invoice in invoices if client in (None, invoice.client)))


def replies(today: date) -> dict[str, object]:
    def day(offset: int) -> str:
        return (today + timedelta(days=offset)).isoformat()

    def at(offset: int) -> str:
        return day(offset) + "T02:00:00Z"

    def owes(client: str) -> dict[str, str]:
        return {"id": client, "name": NAMES[client], "currency": "PHP", "due": owed(IN_TIME, client), "overdue": owed(LATE, client)}

    def alert(kind: str, invoice: Invoice) -> dict[str, str]:
        return {"estimate_id": key(invoice.n), "kind": kind, "client_id": invoice.client, "client_name": NAMES[invoice.client],
                "number": invoice.number, "currency": "PHP", "balance": pesos(invoice.balance), "due_date": day(invoice.due)}

    def record(invoice: Invoice) -> dict[str, str]:
        return {"id": key(invoice.n), "root_id": key(invoice.n), "number": invoice.number, "issue_date": day(invoice.issued),
                "due_date": day(invoice.due), "currency": "PHP", "total": pesos(invoice.total), "balance": pesos(invoice.balance),
                "state": invoice.state}

    def listed(invoices: list[Invoice]) -> dict[str, object]:
        return {"next": None, "invoices": [{**record(invoice), "client_id": invoice.client, "client_name": NAMES[invoice.client],
                                            "saved_at": at(invoice.issued)} for invoice in invoices]}

    def event(kind: str, when: int, n: int, amount: int) -> dict[str, str | None]:
        paid = kind == "payment"
        return {"kind": kind, "at": at(when), "label": f"INV-{n:04d}", "currency": "PHP", "amount": pesos(amount),
                "paid_on": day(when) if paid else None, "payment_id": key(900 + n) if paid else None}

    def reach(client: str, email: str) -> dict[str, object]:
        """A client with every way to reach them."""
        return {"id": client, "name": NAMES[client], "email": email, "phone": "", "messenger": "", "instagram": "", "telegram": "",
                "channel": "email", "opted_out": False}

    def reminders(n: int, email: str, days: tuple[int, ...]) -> dict[str, object]:
        """Reminders that run for one invoice, in the app's own words. The days that have come were sent, so none is waiting."""
        invoice = next(invoice for invoice in OPEN if invoice.n == n)
        words = {-3: "A quick note that this one is due soon. Let me know if you have any questions.", 0: "A friendly reminder about this one.",
                 7: "I’m following up on this one. If it’s already settled, just let me know.",
                 30: "This is my last reminder about this one. Please let me know when you can settle it."}
        steps = [(place, after, invoice.due + after) for place, after in enumerate(days)]
        return {"id": key(700 + n), "estimate_id": key(n), "number": invoice.number, "client": reach(invoice.client, email),
                "currency": "PHP", "balance": pesos(invoice.balance), "due_date": day(invoice.due), "state": "running", "ready": None,
                "steps": [{"position": place, "send_on": day(when), "channel": "email", "words": f"Hi {NAMES[invoice.client]},\n\n{words[after]}",
                           "status": "sent" if when <= 0 else "planned", "settled_at": at(when) if when <= 0 else None}
                          for place, after, when in steps]}

    def step(name: str, offset: int, then: str) -> dict[str, object]:
        unpaid = {"all": [{"fact": "payment_status", "any_of": ["unpaid", "partially_paid"]},
                          *({"fact": fact, "equals": False} for fact in
                            ("reply_observed", "disputed", "payment_pending", "proof_pending"))]}
        late = {"profile_checkpoint": offset} if offset > 0 else {}
        return {"name": name, "schedule": {"anchor": "due_date", "offset_days": offset, "local_time": "09:00"},
                "clauses": [{"when": unpaid, "then": then}], "otherwise": "record_activity", **late}

    def item(name: str, count: int, unit: str, price: int) -> dict[str, str]:
        return {"description": name, "quantity": str(count), "unit": unit, "unit_price": pesos(price),
                "discount_percent": "0", "tax_percent": "0"}

    saved = [{"id": key(invoice.n), "created_at": at(invoice.issued), "currency": "PHP", "archive": [],
              "items": [{"quantity": str(quantity), "unit_price": pesos(price)} for quantity, price in invoice.lines]} for invoice in INVOICES]
    words = [{"draft_id": key(invoice.n), "client": NAMES[invoice.client], "number": invoice.number, "total": pesos(invoice.total)}
             for invoice in INVOICES]
    river = [invoice for invoice in INVOICES if invoice.client == RIVER]
    month = [invoice for invoice in INVOICES if invoice.issued >= -30]
    late, today_due, soon = LATE[0], IN_TIME[3], IN_TIME[2]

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
        # Shared by both editors and the service drawing the Standard PDF. The screenshot account has no subscription.
        "store-invoice": {
            "client_name": "Dirk", "payment_terms_days": INVOICE_TERMS, "draft_number": "INV-0104",
            "sender": {"name": "NasrinAI Software Development", "address": "", "email": "", "phone": "", "tax_id": "", "website": ""},
            "payment_instructions": "Use INV-0104 as your transfer reference.",
            "invoice": {
                "currency": "PHP", "issue_date": day(0), "due_date": day(INVOICE_TERMS),
                "notes": "Thank you for working with us.", "terms": "Net 14 days",
                "items": [item("Web design", 3, "hr", 1500), item("Landing page", 1, "set", 3500), item("Website care", 2, "mo", 1000)],
            },
        },
        "/api/v1/capabilities": {"verified_identity": True, "premium_designs": False, "complete_drafts_configured": True},
        "/api/v1/personal/invoices": listed(INVOICES),
        "/api/v1/personal/invoices?state=open": listed(OPEN),
        "/api/v1/personal/invoices?state=overdue": listed(LATE),
        "/api/v1/personal/invoices?state=paid": listed([invoice for invoice in INVOICES if not invoice.balance]),
        "/api/v1/personal/invoices?state=archived": listed([]),
        "/api/v1/personal/invoices/next-number": {"number": "INV-0104"},
        "/api/v1/personal/receivables": {
            "money": [{"currency": "PHP", "due": owed(IN_TIME), "overdue": owed(LATE), "due_count": len(IN_TIME), "overdue_count": len(LATE)}],
            "clients": [owes(RIVER), owes(HAVEN), owes(DIRK), owes(KAPE)]},
        "/api/v1/personal/receivables/alerts": {
            "alerts": [alert("overdue", late), alert("due_today", today_due), alert("due_soon", soon)], "more": 0},
        "/api/v1/personal/summary": {
            "starts_at": at(-30), "as_of": at(0), "personal_client_count": len(NAMES),
            "currencies": [{"currency": "PHP", "complete_count": len(month), "legacy_count": 0,
                            "provisional_total": pesos(sum(invoice.total for invoice in month))}]},
        "/api/v1/personal/clients/" + RIVER: {
            "id": RIVER, "name": NAMES[RIVER], "email": "accounts@riverlane.example", "design": None, "estimate_count": len(river),
            "money": [{"currency": "PHP", "collected": pesos(sum(invoice.paid for invoice in river)),
                       "due": owed(IN_TIME, RIVER), "overdue": owed(LATE, RIVER)}],
            "estimates": [record(invoice) for invoice in river],
            "activity": [event("saved", -2, 103, 6000), event("payment", -3, 99, 4500), event("payment", -31, 98, 7500),
                         event("saved", -35, 99, 9000)]},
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
            reach(RIVER, "accounts@riverlane.example")],
        "/api/v1/personal/messages": [reminders(99, "accounts@riverlane.example", (-3, 0, 7, 30)), reminders(100, "dirk@example.com", (-3, 0, 7, 30))],
        "/rest/v1/recurring_draft_rules": [],
        "/rest/v1/recurring_draft_runs": [],
        "/rest/v1/rpc/recurring_drafts_worker_available": False,
        "/rest/v1/business_profiles": [{"profile": {"use": "business", "name": "NasrinAI Software Development", "category": "technology"}}],
        "/rest/v1/invoice_drafts": saved,
        # One table answers three questions: the words of each invoice, which are complete, and which have a newer version.
        "/rest/v1/invoice_draft_snapshots": words,
        "/rest/v1/invoice_draft_snapshots?select=draft_id": [{"draft_id": row["draft_id"]} for row in words],
        "/rest/v1/invoice_draft_snapshots?select=previous_draft_id": [],
    }


if __name__ == "__main__":
    print(json.dumps(replies(date.today()), ensure_ascii=False))
