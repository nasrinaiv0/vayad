"""Fictional demo workspace produced by running the real engine on a fake clock.

Enabled only with ``VAYAD_DEMO_FIXTURES=1`` (local and CI). Every value is derived by the
same invoicing, payment and automation code paths used for real data; nothing in the
frontend is hardcoded. All names, addresses and amounts are fictional.
"""
from __future__ import annotations

import json
from datetime import UTC, date, datetime, timedelta
from functools import lru_cache
from typing import Literal
from zoneinfo import ZoneInfo

from .automation import example_rule
from .domain import StrictModel
from .engine import Engine
from .invoicing import is_overdue, payment_status
from .mail import FakeEmailProvider
from .payments import HmacSignedProvider, create_portal_link, paid_minor, reconcile, token_hash
from .store import Client, EmailConnection, Invoice, Membership, Store, Workspace

ZONE = ZoneInfo("Asia/Manila")
NOW = datetime(2026, 12, 6, 10, 0, tzinfo=ZONE)
OWNER = "demo_owner"
SECRET = b"demo-only-webhook-secret-not-a-real-key"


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
    lifecycle: Literal["draft", "issued", "void"]
    payment_status: str
    overdue: bool
    delivery: Literal["none", "provider_accepted", "bounced", "unknown"]
    automation: Literal["none", "active", "paused", "stopped", "completed"]
    next_send_local: str | None


class DemoActivity(StrictModel):
    at: str
    kind: str
    summary: str
    source: str
    certainty: str
    invoice_number: str | None


class DemoClient(StrictModel):
    id: str
    name: str
    email: str
    invoice_count: int
    invoiced_minor: int
    collected_minor: int
    outstanding_minor: int
    overdue_minor: int
    activity: list[DemoActivity]


class CurrencyTotals(StrictModel):
    currency: str
    invoiced_minor: int
    collected_minor: int
    outstanding_minor: int
    overdue_minor: int
    due_soon_minor: int
    collection_rate_bp: int


class Upcoming(StrictModel):
    invoice_number: str
    client_name: str
    step: str
    local: str


class DemoWorkspace(StrictModel):
    label: Literal["Fictional sample data"] = "Fictional sample data"
    as_of: str
    workspace_name: str
    timezone: str
    totals: list[CurrencyTotals]
    active_clients: int
    invoices: list[DemoInvoice]
    clients: list[DemoClient]
    upcoming: list[Upcoming]
    exceptions: list[DemoActivity]


SEED: list[tuple[str, str, str, int, date, date, Literal["draft", "issued"]]] = [
    # (invoice id, number, client, total minor PHP, issue, due, lifecycle)
    ("i43", "INV-0043", "pine", 975_000, date(2026, 11, 1), date(2026, 11, 30), "issued"),
    ("i44", "INV-0044", "summit", 1_800_000, date(2026, 11, 20), date(2026, 12, 20), "issued"),
    ("i45", "INV-0045", "luna", 450_000, date(2026, 12, 2), date(2027, 1, 2), "draft"),
    ("i46", "INV-0046", "nova", 800_000, date(2026, 11, 25), date(2026, 12, 9), "issued"),
    ("i47", "INV-0047", "atlas", 1_250_000, date(2026, 11, 4), date(2026, 12, 4), "issued"),
    ("i48", "INV-0048", "horizon", 1_500_000, date(2026, 11, 26), date(2026, 12, 5), "issued"),
]
CLIENTS = {"horizon": ("Horizon Studio", "ap@horizon-studio.example"),
           "atlas": ("Atlas Hotel", "accounts@atlas-hotel.example"),
           "nova": ("Nova Creative", "hello@nova-creative.example"),
           "luna": ("Luna Restaurant", "owner@luna-restaurant.example"),
           "summit": ("Summit Services", "finance@summit-services.example"),
           "pine": ("Pine Consulting", "billing@pine-consulting.example")}


def _build() -> tuple[Store, Engine]:
    store = Store()
    with store.transaction() as s:
        s.workspaces["demo"] = Workspace("demo", "Horizon", "Asia/Manila",
                                         owner_email="billing@horizon.example",
                                         owner_phone="+63 2 8000 0000")
        s.memberships.append(Membership("demo", OWNER, "owner"))
        for cid, (name, email) in CLIENTS.items():
            s.clients[cid] = Client(cid, "demo", name, email)
        for iid, number, cid, total, issued, due, life in SEED:
            s.invoices[iid] = Invoice(iid, "demo", cid, number, "PHP", total, issued, due, life)
        s.connections["c1"] = EmailConnection("c1", "demo", "fake", "billing@horizon.example",
                                              status="connected", scopes=("send",),
                                              token_ref="vault://demo")
    engine = Engine(store, {"fake": FakeEmailProvider()}, portal_base="https://pay.vayad.example")
    provider = HmacSignedProvider("sandbox", [SECRET])
    start = datetime(2026, 11, 1, 8, tzinfo=ZONE)
    version = engine.approve("demo", example_rule(), actor=OWNER, now=start)
    tokens: dict[str, str] = {}
    for iid, *_rest, life in SEED:
        if life != "issued":
            continue
        issue_at = datetime.combine(store.state.invoices[iid].issue_date, datetime.min.time(),
                                    ZONE) + timedelta(hours=9)
        tokens[iid] = create_portal_link(store, workspace_id="demo", invoice_id=iid,
                                         now=issue_at, actor=OWNER)
        engine.portal_tokens[iid] = tokens[iid]
        engine.assign("demo", iid, version, "c1", actor=OWNER, now=issue_at)

    def pay(iid: str, event: str, amount: int, at: datetime) -> None:
        body = json.dumps({"id": event, "type": "payment.paid", "payment_id": "p" + event,
                           "reference": token_hash(tokens[iid]), "amount_minor": amount,
                           "currency": "PHP", "occurred_at": at.astimezone(UTC).isoformat(),
                           "merchant_id": "demo_merchant"}).encode()
        verified = provider.verify({"vayad-signature": provider.sign(body, at)}, body, at)
        reconcile(store, verified, merchants={"demo": "demo_merchant"}, now=at)

    payments = {datetime(2026, 11, 29, 14, tzinfo=ZONE): ("i43", 975_000),
                datetime(2026, 12, 4, 16, tzinfo=ZONE): ("i48", 1_500_000),
                datetime(2026, 12, 1, 11, tzinfo=ZONE): ("i44", 600_000)}
    clock = start
    while clock <= NOW:
        for at, (iid, amount) in payments.items():
            if clock - timedelta(hours=1) < at <= clock and amount:
                pay(iid, f"e{iid}", amount, at)
        engine.run_due("demo-worker", clock)
        clock += timedelta(hours=1)
    return store, engine


@lru_cache(maxsize=1)
def demo_workspace() -> DemoWorkspace:
    store, _ = _build()
    s = store.read()
    today = NOW.date()
    numbers = {i.id: i.number for i in s.invoices.values()}
    invoices: list[DemoInvoice] = []
    for inv in sorted(s.invoices.values(), key=lambda i: i.number, reverse=True):
        paid = paid_minor(s, inv.id)
        outstanding = max(inv.total_minor - paid, 0) if inv.lifecycle == "issued" else 0
        a = next((x for x in s.assignments.values() if x.invoice_id == inv.id), None)
        jobs = sorted((j for j in s.jobs.values() if j.invoice_id == inv.id),
                      key=lambda j: j.run_at)
        accepted = [j for j in jobs if j.state in ("provider_accepted", "bounced", "unknown")]
        nxt = next((j for j in jobs if j.state == "scheduled"), None)
        invoices.append(DemoInvoice(
            id=inv.id, number=inv.number, client_id=inv.client_id,
            client_name=s.clients[inv.client_id].name, currency=inv.currency,
            total_minor=inv.total_minor, paid_minor=paid, outstanding_minor=outstanding,
            issue_date=inv.issue_date.isoformat(), due_date=inv.due_date.isoformat(),
            lifecycle=inv.lifecycle,
            payment_status=payment_status(inv.total_minor, paid) if inv.lifecycle == "issued"
            else "draft",
            overdue=is_overdue(lifecycle=inv.lifecycle, due_date=inv.due_date,
                               outstanding_minor=outstanding, today=today),
            delivery=accepted[-1].state if accepted else "none",  # type: ignore[arg-type]
            automation=a.status if a else "none",
            next_send_local=nxt.local_intent if nxt else None))
    issued = [i for i in invoices if i.lifecycle == "issued"]
    soon = today + timedelta(days=7)
    totals = []
    for cur in sorted({i.currency for i in issued}):
        rows = [i for i in issued if i.currency == cur]
        invoiced = sum(i.total_minor for i in rows)
        collected = sum(i.paid_minor for i in rows)
        totals.append(CurrencyTotals(
            currency=cur, invoiced_minor=invoiced, collected_minor=collected,
            outstanding_minor=sum(i.outstanding_minor for i in rows),
            overdue_minor=sum(i.outstanding_minor for i in rows if i.overdue),
            due_soon_minor=sum(i.outstanding_minor for i in rows if not i.overdue and
                               date.fromisoformat(i.due_date) <= soon),
            collection_rate_bp=(collected * 10000 // invoiced) if invoiced else 0))

    def acts(client_id: str | None) -> list[DemoActivity]:
        return [DemoActivity(at=e.at.isoformat(), kind=e.kind, summary=e.summary,
                             source=e.source, certainty=e.certainty,
                             invoice_number=numbers.get(e.invoice_id or ""))
                for e in sorted(s.activity, key=lambda e: (e.at, e.id), reverse=True)
                if client_id is None or e.client_id == client_id]
    clients = []
    for cid, c in s.clients.items():
        rows = [i for i in issued if i.client_id == cid]
        clients.append(DemoClient(
            id=cid, name=c.name, email=c.email,
            invoice_count=len([i for i in invoices if i.client_id == cid]),
            invoiced_minor=sum(i.total_minor for i in rows),
            collected_minor=sum(i.paid_minor for i in rows),
            outstanding_minor=sum(i.outstanding_minor for i in rows),
            overdue_minor=sum(i.outstanding_minor for i in rows if i.overdue),
            activity=acts(cid)[:20]))
    upcoming = [Upcoming(invoice_number=s.invoices[j.invoice_id].number,
                         client_name=s.clients[s.invoices[j.invoice_id].client_id].name,
                         step=s.rule_versions[j.rule_version_id]["rule"].steps[j.step_index].name
                         if j.step_index >= 0 else "Payment acknowledgment",
                         local=j.local_intent)
                for j in sorted(s.jobs.values(), key=lambda j: j.run_at)
                if j.state == "scheduled"][:6]
    exceptions = [a for a in acts(None) if a.kind in ("automation.review", "email.bounced",
                                                      "email.unknown", "email.failed",
                                                      "payment.review")][:5]
    return DemoWorkspace(as_of=NOW.isoformat(), workspace_name="Horizon", timezone="Asia/Manila",
                         totals=totals, active_clients=len({i.client_id for i in issued}),
                         invoices=invoices, clients=sorted(clients, key=lambda c: c.name),
                         upcoming=upcoming, exceptions=exceptions)
