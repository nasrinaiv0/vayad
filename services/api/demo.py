"""Fictional demo workspace produced by running the real engine on a fake clock.

Enabled only with ``VAYAD_DEMO_FIXTURES=1`` (local and CI) and never in Vercel production.
Every value is derived by the same invoicing, payment and automation code paths used for
real data; the frontend hardcodes nothing. All names, addresses and amounts are fictional.
"""
from __future__ import annotations

import json
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from functools import lru_cache
from typing import Literal
from zoneinfo import ZoneInfo

from .automation import example_rule
from .domain import StrictModel
from .engine import Engine
from .invoicing import (
    InvoiceDraftInput,
    InvoiceLineInput,
    compute_totals,
    is_overdue,
    payment_status,
    to_minor,
)
from .mail import FakeEmailProvider
from .payments import HmacSignedProvider, create_portal_link, paid_minor, reconcile, token_hash
from .store import Client, EmailConnection, Invoice, Membership, State, Store, Workspace

ZONE = ZoneInfo("Asia/Manila")
NOW = datetime(2026, 12, 6, 10, 0, tzinfo=ZONE)
OWNER = "demo_owner"
SECRET = b"demo-only-webhook-secret-not-a-real-key"
Status = Literal["draft", "ready", "sent", "partially_paid", "paid", "overdue", "void"]


class DemoLine(StrictModel):
    description: str
    quantity: str
    unit: str
    unit_price: str
    amount: str


class DemoStep(StrictModel):
    step: str
    local: str
    state: str
    reason: str


class DemoInvoice(StrictModel):
    id: str
    number: str
    client_id: str
    client_name: str
    currency: str
    total_minor: int
    paid_minor: int
    outstanding_minor: int
    issue_date: str
    due_date: str
    paid_at: str | None
    lifecycle: Literal["draft", "issued", "void"]
    payment_status: str
    overdue: bool
    status: Status
    delivery: Literal["none", "provider_accepted", "bounced", "unknown"]
    automation: Literal["none", "active", "paused", "stopped", "completed"]
    next_send_local: str | None
    lines: list[DemoLine]
    subtotal: str
    tax_total: str
    schedule: list[DemoStep]


class DemoActivity(StrictModel):
    at: str
    kind: str
    summary: str
    source: str
    certainty: str
    invoice_number: str | None


class MonthPoint(StrictModel):
    month: str  # YYYY-MM
    collected_minor: int


class DemoClient(StrictModel):
    id: str
    name: str
    email: str
    since: str
    last_invoice_date: str
    invoice_count: int
    invoiced_minor: int
    collected_minor: int
    outstanding_minor: int
    overdue_minor: int
    avg_days_to_pay: int | None
    series: list[MonthPoint]
    activity: list[DemoActivity]


class CurrencyTotals(StrictModel):
    currency: str
    invoiced_minor: int
    collected_minor: int
    outstanding_minor: int
    overdue_minor: int
    due_soon_minor: int
    collection_rate_bp: int
    collected_30d_minor: int
    collected_prev_30d_minor: int
    trend_bp: int | None
    series: list[MonthPoint]


class Upcoming(StrictModel):
    invoice_id: str
    invoice_number: str
    client_name: str
    step: str
    local: str


class DemoWorkspace(StrictModel):
    label: Literal["Fictional sample data"] = "Fictional sample data"
    as_of: str
    workspace_name: str
    owner_email: str
    timezone: str
    totals: list[CurrencyTotals]
    active_clients: int
    avg_days_to_pay: int | None
    invoices: list[DemoInvoice]
    clients: list[DemoClient]
    upcoming: list[Upcoming]
    exceptions: list[DemoActivity]


CLIENTS = {"horizon": ("Horizon Studio", "ap@horizon-studio.example"),
           "atlas": ("Atlas Hotel", "accounts@atlas-hotel.example"),
           "nova": ("Nova Creative", "hello@nova-creative.example"),
           "luna": ("Luna Restaurant", "owner@luna-restaurant.example"),
           "summit": ("Summit Services", "finance@summit-services.example"),
           "pine": ("Pine Consulting", "billing@pine-consulting.example"),
           "city": ("City Logistics", "ap@city-logistics.example"),
           "evergreen": ("Evergreen Events", "team@evergreen-events.example")}

Line = tuple[str, str, str, str]  # description, quantity, unit, unit price
# number, client, issue date, payment terms (days), lines, tax %, payment (date, pesos|None=full)
SEED: list[tuple[int, str, date, int, list[Line], str, tuple[date, int | None] | None]] = [
    (31, "horizon", date(2026, 7, 2), 14, [("Brand workshop", "1", "day", "18000")], "0",
     (date(2026, 7, 13), None)),
    (32, "atlas", date(2026, 7, 9), 30, [("Room signage set", "12", "pc", "1250")], "12",
     (date(2026, 8, 3), None)),
    (33, "summit", date(2026, 7, 21), 30, [("Monthly retainer", "1", "mo", "16500")], "0",
     (date(2026, 8, 18), None)),
    (34, "pine", date(2026, 8, 6), 21, [("Advisory session", "6", "hr", "1500")], "0",
     (date(2026, 8, 24), None)),
    (35, "horizon", date(2026, 8, 18), 14, [("Campaign design", "1", "lot", "22500")], "0",
     (date(2026, 8, 29), None)),
    (36, "city", date(2026, 9, 1), 30, [("Route mapping", "1", "lot", "14800")], "12",
     (date(2026, 9, 25), None)),
    (37, "luna", date(2026, 9, 10), 14, [("Menu photography", "1", "day", "9500")], "0",
     (date(2026, 9, 22), None)),
    (38, "evergreen", date(2026, 9, 24), 30, [("Event collateral", "1", "lot", "25000")], "0",
     (date(2026, 10, 20), None)),
    (39, "atlas", date(2026, 10, 5), 30, [("Lobby wayfinding", "1", "lot", "31000")], "12",
     (date(2026, 10, 28), None)),
    (40, "nova", date(2026, 10, 16), 21, [("Illustration pack", "10", "pc", "3000")], "0",
     (date(2026, 11, 4), None)),
    (41, "summit", date(2026, 11, 2), 30, [("Monthly retainer", "1", "mo", "16500")], "0",
     (date(2026, 11, 26), None)),
    (42, "city", date(2026, 11, 9), 30, [("Fleet decals", "20", "pc", "310")], "0",
     (date(2026, 12, 2), None)),
    (43, "pine", date(2026, 11, 1), 29, [("Advisory session", "6.5", "hr", "1500")], "0",
     (date(2026, 11, 29), None)),
    (44, "summit", date(2026, 11, 20), 30, [("Process audit", "1", "lot", "18000")], "0",
     (date(2026, 12, 1), 6000)),
    (45, "luna", date(2026, 12, 2), 31, [("Social media kit", "1", "lot", "4500")], "0", None),
    (46, "nova", date(2026, 11, 25), 14, [("Logo refresh", "1", "lot", "8000")], "0", None),
    (47, "atlas", date(2026, 11, 4), 30, [("Consulting", "8", "hr", "1500"),
                                         ("Project services", "1", "lot", "500")], "0", None),
    (48, "horizon", date(2026, 11, 26), 9, [("Consulting", "8", "hr", "1500"),
                                           ("Project services", "1", "lot", "3000")], "0",
     (date(2026, 12, 4), None)),
]
DRAFTS = {45}


def _draft(lines: list[Line], tax: str, issue: date, due: date) -> InvoiceDraftInput:
    return InvoiceDraftInput(currency="PHP", issue_date=issue, due_date=due, items=[
        InvoiceLineInput(description=d, quantity=q, unit=u, unit_price=p, tax_percent=tax)
        for d, q, u, p in lines])


def _build() -> tuple[Store, dict[str, InvoiceDraftInput], dict[str, datetime]]:
    store = Store()
    drafts: dict[str, InvoiceDraftInput] = {}
    with store.transaction() as s:
        s.workspaces["demo"] = Workspace("demo", "Horizon", "Asia/Manila",
                                         owner_email="billing@horizon.example",
                                         owner_phone="+63 2 8000 0000")
        s.memberships.append(Membership("demo", OWNER, "owner"))
        for cid, (name, email) in CLIENTS.items():
            s.clients[cid] = Client(cid, "demo", name, email)
        for num, cid, issue, terms, lines, tax, _pay in SEED:
            iid = f"i{num}"
            due = issue + timedelta(days=terms)
            drafts[iid] = _draft(lines, tax, issue, due)
            total = to_minor(Decimal(compute_totals(drafts[iid]).total), "PHP")
            s.invoices[iid] = Invoice(iid, "demo", cid, f"INV-{num:04d}", "PHP", total, issue, due,
                                      "draft" if num in DRAFTS else "issued")
        s.connections["c1"] = EmailConnection("c1", "demo", "fake", "billing@horizon.example",
                                              status="connected", scopes=("send",),
                                              token_ref="vault://demo")
    engine = Engine(store, {"fake": FakeEmailProvider()}, portal_base="https://pay.vayad.example")
    provider = HmacSignedProvider("sandbox", [SECRET])
    start = datetime(2026, 7, 1, 8, tzinfo=ZONE)
    version = engine.approve("demo", example_rule(), actor=OWNER, now=start)
    tokens: dict[str, str] = {}
    payments: list[tuple[datetime, str, int]] = []
    for num, _cid, issue, _terms, _lines, _tax, pay in SEED:
        iid = f"i{num}"
        if num in DRAFTS:
            continue
        issue_at = datetime.combine(issue, datetime.min.time(), ZONE) + timedelta(hours=9)
        tokens[iid] = create_portal_link(store, workspace_id="demo", invoice_id=iid, now=issue_at,
                                         actor=OWNER)
        engine.portal_tokens[iid] = tokens[iid]
        engine.assign("demo", iid, version, "c1", actor=OWNER, now=issue_at)
        if pay:
            amount = pay[1] * 100 if pay[1] else store.state.invoices[iid].total_minor
            payments.append((datetime.combine(pay[0], datetime.min.time(), ZONE)
                             + timedelta(hours=14), iid, amount))
    payments.sort()
    paid_at: dict[str, datetime] = {}

    def pay_now(at: datetime, iid: str, amount: int) -> None:
        body = json.dumps({"id": "evt_" + iid, "type": "payment.paid", "payment_id": "pay_" + iid,
                           "reference": token_hash(tokens[iid]), "amount_minor": amount,
                           "currency": "PHP", "occurred_at": at.astimezone(UTC).isoformat(),
                           "merchant_id": "demo_merchant"}).encode()
        event = provider.verify({"vayad-signature": provider.sign(body, at)}, body, at)
        reconcile(store, event, merchants={"demo": "demo_merchant"}, now=at)
        paid_at[iid] = at

    # Event-driven fake clock: advance to the next job or payment instead of every hour.
    clock = start
    while clock <= NOW:
        while payments and payments[0][0] <= clock:
            at, iid, amount = payments.pop(0)
            pay_now(at, iid, amount)
        engine.run_due("demo-worker", clock)
        pending = [j.run_at for j in store.state.jobs.values()
                   if j.state == "scheduled" and j.run_at > clock]
        pending += [j.next_attempt_at for j in store.state.jobs.values()
                    if j.state == "retry_scheduled" and j.next_attempt_at]
        nxt = min([*pending, *(p[0] for p in payments[:1]), NOW + timedelta(seconds=1)])
        clock = max(nxt, clock + timedelta(minutes=1))
    return store, drafts, paid_at


def _series(s: State, invoice_ids: set[str], months: list[str]) -> list[MonthPoint]:
    by_month = dict.fromkeys(months, 0)
    for a in s.allocations:
        key = a["at"].astimezone(ZONE).strftime("%Y-%m")
        if a["invoice_id"] in invoice_ids and key in by_month:
            by_month[key] += a["amount_minor"]
    return [MonthPoint(month=m, collected_minor=v) for m, v in by_month.items()]


def _status(inv: DemoInvoice) -> Status:
    if inv.lifecycle != "issued":
        return "void" if inv.lifecycle == "void" else "draft"
    if inv.payment_status in ("paid", "overpaid"):
        return "paid"
    if inv.overdue:
        return "overdue"
    if inv.payment_status == "partially_paid":
        return "partially_paid"
    return "sent" if inv.delivery == "provider_accepted" else "ready"


@lru_cache(maxsize=1)
def demo_workspace() -> DemoWorkspace:
    store, drafts, paid_at = _build()
    s = store.read()
    today = NOW.date()
    numbers = {i.id: i.number for i in s.invoices.values()}
    months: list[str] = []
    cursor = date(today.year, today.month, 1)
    for _ in range(6):
        months.insert(0, cursor.strftime("%Y-%m"))
        cursor = (cursor - timedelta(days=1)).replace(day=1)
    invoices: list[DemoInvoice] = []
    for inv in sorted(s.invoices.values(), key=lambda i: i.number, reverse=True):
        paid = paid_minor(s, inv.id)
        outstanding = max(inv.total_minor - paid, 0) if inv.lifecycle == "issued" else 0
        a = next((x for x in s.assignments.values() if x.invoice_id == inv.id), None)
        jobs = sorted((j for j in s.jobs.values() if j.invoice_id == inv.id),
                      key=lambda j: j.run_at)
        accepted = [j for j in jobs if j.state in ("provider_accepted", "bounced", "unknown")]
        nxt = next((j for j in jobs if j.state == "scheduled"), None)
        draft = drafts[inv.id]
        totals = compute_totals(draft)
        rule = s.rule_versions[a.rule_version_id]["rule"] if a else None
        row = DemoInvoice(
            id=inv.id, number=inv.number, client_id=inv.client_id,
            client_name=s.clients[inv.client_id].name, currency=inv.currency,
            total_minor=inv.total_minor, paid_minor=paid, outstanding_minor=outstanding,
            issue_date=inv.issue_date.isoformat(), due_date=inv.due_date.isoformat(),
            paid_at=paid_at[inv.id].isoformat() if inv.id in paid_at else None,
            lifecycle=inv.lifecycle,
            payment_status=payment_status(inv.total_minor, paid) if inv.lifecycle == "issued"
            else "unpaid",
            overdue=is_overdue(lifecycle=inv.lifecycle, due_date=inv.due_date,
                               outstanding_minor=outstanding, today=today),
            status="draft",
            delivery=accepted[-1].state if accepted else "none",  # type: ignore[arg-type]
            automation=a.status if a else "none",
            next_send_local=nxt.local_intent if nxt else None,
            lines=[DemoLine(description=x.description, quantity=x.quantity, unit=x.unit,
                            unit_price=x.unit_price, amount=lt.net)
                   for x, lt in zip(draft.items, totals.lines, strict=True)],
            subtotal=totals.subtotal, tax_total=totals.tax_total,
            schedule=[DemoStep(step=rule.steps[j.step_index].name if rule and j.step_index >= 0
                               else "Payment acknowledgment", local=j.local_intent,
                               state=j.state, reason=j.reason) for j in jobs])
        invoices.append(row.model_copy(update={"status": _status(row)}))
    issued = [i for i in invoices if i.lifecycle == "issued"]
    soon = today + timedelta(days=7)

    def window(start: datetime, end: datetime, ids: set[str]) -> int:
        return sum(a["amount_minor"] for a in s.allocations
                   if a["invoice_id"] in ids and start < a["at"] <= end)

    totals_out = []
    for cur in sorted({i.currency for i in issued}):
        rows = [i for i in issued if i.currency == cur]
        ids = {i.id for i in rows}
        invoiced = sum(i.total_minor for i in rows)
        collected = sum(i.paid_minor for i in rows)
        last30 = window(NOW - timedelta(days=30), NOW, ids)
        prev30 = window(NOW - timedelta(days=60), NOW - timedelta(days=30), ids)
        totals_out.append(CurrencyTotals(
            currency=cur, invoiced_minor=invoiced, collected_minor=collected,
            outstanding_minor=sum(i.outstanding_minor for i in rows),
            overdue_minor=sum(i.outstanding_minor for i in rows if i.overdue),
            due_soon_minor=sum(i.outstanding_minor for i in rows if not i.overdue and
                               date.fromisoformat(i.due_date) <= soon),
            collection_rate_bp=(collected * 10000 // invoiced) if invoiced else 0,
            collected_30d_minor=last30, collected_prev_30d_minor=prev30,
            trend_bp=((last30 - prev30) * 10000 // prev30) if prev30 else None,
            series=_series(s, ids, months)))

    def acts(client_id: str | None) -> list[DemoActivity]:
        return [DemoActivity(at=e.at.isoformat(), kind=e.kind, summary=e.summary,
                             source=e.source, certainty=e.certainty,
                             invoice_number=numbers.get(e.invoice_id or ""))
                for e in sorted(s.activity, key=lambda e: (e.at, e.id), reverse=True)
                if client_id is None or e.client_id == client_id]

    def avg_days(rows: list[DemoInvoice]) -> int | None:
        days = [(date.fromisoformat(i.paid_at[:10]) - date.fromisoformat(i.issue_date)).days
                for i in rows if i.paid_at and i.payment_status == "paid"]
        return round(sum(days) / len(days)) if days else None

    clients = []
    for cid, c in s.clients.items():
        mine = [i for i in invoices if i.client_id == cid]
        rows = [i for i in mine if i.lifecycle == "issued"]
        dates = sorted(i.issue_date for i in mine)
        clients.append(DemoClient(
            id=cid, name=c.name, email=c.email, since=dates[0], last_invoice_date=dates[-1],
            invoice_count=len(mine), invoiced_minor=sum(i.total_minor for i in rows),
            collected_minor=sum(i.paid_minor for i in rows),
            outstanding_minor=sum(i.outstanding_minor for i in rows),
            overdue_minor=sum(i.outstanding_minor for i in rows if i.overdue),
            avg_days_to_pay=avg_days(rows), series=_series(s, {i.id for i in rows}, months),
            activity=acts(cid)[:30]))
    upcoming = [Upcoming(invoice_id=j.invoice_id, invoice_number=s.invoices[j.invoice_id].number,
                         client_name=s.clients[s.invoices[j.invoice_id].client_id].name,
                         step=s.rule_versions[j.rule_version_id]["rule"].steps[j.step_index].name
                         if j.step_index >= 0 else "Payment acknowledgment",
                         local=j.local_intent)
                for j in sorted(s.jobs.values(), key=lambda j: j.run_at)
                if j.state == "scheduled"][:6]
    exceptions = [a for a in acts(None) if a.kind in ("automation.review", "email.bounced",
                                                      "email.unknown", "email.failed",
                                                      "payment.review")][:5]
    return DemoWorkspace(as_of=NOW.isoformat(), workspace_name="Horizon",
                         owner_email="billing@horizon.example", timezone="Asia/Manila",
                         totals=totals_out, active_clients=len({i.client_id for i in issued}),
                         avg_days_to_pay=avg_days(issued), invoices=invoices,
                         clients=sorted(clients, key=lambda c: c.name),
                         upcoming=upcoming, exceptions=exceptions)
