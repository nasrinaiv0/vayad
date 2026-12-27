"""The store pictures show made-up invoices and reminders. Every number in them must be one that Vayad would really work out."""
import json
import runpy
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from pathlib import Path

import pytest
from pydantic import TypeAdapter

from services.api.automation import group_collection_rule
from services.api.client_profiles import ClientProfile, invoice_state
from services.api.collection_decisions import forecast
from services.api.draft_persistence import PersonalSummary
from services.api.draft_snapshots import DraftContent
from services.api.invoicing import compute_totals
from services.api.message_plans import MessagePlan
from services.api.personal_invoices import InvoicePage, NextInvoiceNumber
from services.api.receivables import OwedAlerts, Receivables

WORLD = runpy.run_path(str(Path(__file__).resolve().parents[3] / "store" / "world.py"))


@pytest.mark.parametrize("today", [date(2026, 12, 25), date(2027, 2, 17)])
def test_the_pictured_reminder_plan_is_the_real_one(today: date) -> None:
    replies, rule = WORLD["replies"](today), group_collection_rule()
    assert replies["/api/v1/automation/group-collection/template"] == rule.model_dump(mode="json", by_alias=True)
    due = today + timedelta(days=WORLD["INVOICE_TERMS"])
    real = forecast(rule, today, due, datetime.combine(today, time(6), UTC), None)
    assert replies["/api/v1/automation/preview"] == real.model_dump(mode="json", by_alias=True)


TODAY = date(2026, 12, 26)
LIST, OPEN, NEXT = "/api/v1/personal/invoices", "/api/v1/personal/invoices?state=open", "/api/v1/personal/invoices/next-number"
OWED, LATE, SUMMARY = "/api/v1/personal/receivables", "/api/v1/personal/receivables/alerts", "/api/v1/personal/summary"
CLIENT, PLANS = "/api/v1/personal/clients/" + WORLD["RIVER"], "/api/v1/personal/messages"


def answer[T](path: str, kind: type[T]) -> T:
    """The made-up reply, read the way the service writes its own."""
    return TypeAdapter(kind).validate_json(json.dumps(WORLD["replies"](TODAY)[path]))


def test_the_store_invoice_needs_no_subscription_and_matches_the_totals() -> None:
    world = WORLD["replies"](TODAY)
    assert world["/api/v1/capabilities"]["premium_designs"] is False
    content = DraftContent.model_validate_json(json.dumps(world["store-invoice"]))
    assert content.draft_number == answer(NEXT, NextInvoiceNumber).number
    assert content.invoice.issue_date == TODAY
    assert content.invoice.due_date == TODAY + timedelta(days=content.payment_terms_days)
    assert not content.payment_methods and not content.presentation
    totals = compute_totals(content.invoice)
    assert totals.total == "10000.00"
    assert totals.model_dump(mode="json") == world["/api/v1/draft/invoice-totals"]


def test_every_pictured_invoice_has_a_number_and_its_real_state() -> None:
    page = answer(LIST, InvoicePage)
    assert [invoice.number for invoice in page.invoices] == [f"INV-{n:04d}" for n in range(103, 97, -1)]
    assert answer(NEXT, NextInvoiceNumber).number == "INV-0104"
    for invoice in page.invoices:
        total, balance = Decimal(invoice.total), Decimal(invoice.balance)
        assert invoice.state == invoice_state(total, total - balance, invoice.due_date, False, TODAY)
    assert answer(OPEN, InvoicePage).invoices == [invoice for invoice in page.invoices if Decimal(invoice.balance) > 0]


def test_what_clients_owe_is_what_their_invoices_say() -> None:
    owing = answer(OPEN, InvoicePage).invoices
    late = [invoice for invoice in owing if invoice.state == "overdue"]
    money = answer(OWED, Receivables).money[0]
    assert (Decimal(money.overdue), money.overdue_count) == (sum(Decimal(invoice.balance) for invoice in late), len(late))
    assert Decimal(money.due) + Decimal(money.overdue) == sum(Decimal(invoice.balance) for invoice in owing)
    assert money.due_count + money.overdue_count == len(owing)
    by_number = {invoice.number: invoice for invoice in owing}
    for alert in answer(LATE, OwedAlerts).alerts:
        found = by_number[alert.number]
        assert (alert.balance, alert.due_date, alert.client_name) == (found.balance, found.due_date, found.client_name)
    river = [invoice for invoice in answer(LIST, InvoicePage).invoices if invoice.client_name == "River Lane Studio"]
    profile = answer(CLIENT, ClientProfile)
    assert [(estimate.number, estimate.balance, estimate.state) for estimate in profile.estimates] == [
        (invoice.number, invoice.balance, invoice.state) for invoice in river]
    assert Decimal(profile.money[0].collected) == sum(Decimal(invoice.total) - Decimal(invoice.balance) for invoice in river)


def test_the_pictured_month_adds_up() -> None:
    summary = answer(SUMMARY, PersonalSummary)
    recent = [invoice for invoice in answer(LIST, InvoicePage).invoices if invoice.issue_date >= summary.starts_at.date()]
    row = summary.currencies[0]
    assert (row.complete_count, Decimal(row.provisional_total or 0)) == (len(recent), sum(Decimal(invoice.total) for invoice in recent))


def test_the_pictured_reminders_belong_to_unpaid_invoices() -> None:
    owing = {invoice.root_id: invoice for invoice in answer(OPEN, InvoicePage).invoices}
    plans = answer(PLANS, list[MessagePlan])
    assert plans
    for plan in plans:
        invoice = owing[plan.estimate_id]
        assert (plan.number, plan.balance, plan.due_date) == (invoice.number, invoice.balance, invoice.due_date)
        days = [step.send_on for step in plan.steps]
        assert days == sorted(set(days))
        assert all((step.send_on <= TODAY) == (step.status == "sent") for step in plan.steps)


def test_the_lines_of_every_pictured_invoice_add_up() -> None:
    replies = WORLD["replies"](TODAY)
    totals = {row["draft_id"]: Decimal(row["total"]) for row in replies["/rest/v1/invoice_draft_snapshots"]}
    assert totals == {saved["id"]: sum(Decimal(item["quantity"]) * Decimal(item["unit_price"]) for item in saved["items"])
                      for saved in replies["/rest/v1/invoice_drafts"]}
    assert totals == {str(invoice.id): Decimal(invoice.total) for invoice in answer(LIST, InvoicePage).invoices}


def test_the_pictures_never_say_estimate() -> None:
    assert "EST-" not in json.dumps(WORLD["replies"](TODAY))
