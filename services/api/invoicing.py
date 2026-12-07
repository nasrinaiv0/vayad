"""Authoritative invoice totals, immutable issuance snapshots and derived statuses.

All money is ``Decimal`` quantized to the currency's minor unit with ROUND_HALF_UP at
each line step (gross, discount, tax), so totals are reproducible from stored inputs.
Amounts in different currencies are never summed; aggregates group by currency.
"""
from __future__ import annotations

import hashlib
import json
import re
from dataclasses import dataclass
from datetime import date, datetime
from decimal import ROUND_HALF_UP, Decimal
from typing import Annotated, Literal

from pydantic import Field, StringConstraints, field_validator

from .domain import IsoDate, MarketCurrency, StrictModel, quantum
from .market_data import MINOR_UNITS

ISSUANCE_CURRENCIES = frozenset({"PHP", "USD", "EUR", "JPY"})
MAX_TOTAL = Decimal(999999999999)  # 10^12 - 1 major units; rejects overflow before storage
HUNDRED = Decimal(100)

# Printable text without control characters; Unicode letters allowed for real names.
SafeText = Annotated[str, StringConstraints(min_length=1, max_length=200, strip_whitespace=True,
                                            pattern=r"^[^\x00-\x1f\x7f]+$")]
OptionalText = Annotated[str, StringConstraints(max_length=1000, pattern=r"^[^\x00-\x08\x0b\x0c\x0e-\x1f\x7f]*$")]
Unit = Annotated[str, StringConstraints(max_length=16, pattern=r"^[^\x00-\x1f\x7f]*$")]
Quantity = Annotated[str, StringConstraints(pattern=r"^(0|[1-9][0-9]{0,5})(\.[0-9]{1,3})?$")]
Price = Annotated[str, StringConstraints(pattern=r"^(0|[1-9][0-9]{0,8})(\.[0-9]{1,4})?$")]
Percent = Annotated[str, StringConstraints(pattern=r"^(100(\.0{1,2})?|[0-9]{1,2}(\.[0-9]{1,2})?)$")]


def money(value: Decimal, currency: str) -> Decimal:
    return value.quantize(quantum(currency), rounding=ROUND_HALF_UP)


def to_minor(value: Decimal, currency: str) -> int:
    return int(money(value, currency).scaleb(MINOR_UNITS[currency]))


def from_minor(value: int, currency: str) -> Decimal:
    return money(Decimal(value).scaleb(-MINOR_UNITS[currency]), currency)


class InvoiceLineInput(StrictModel):
    description: SafeText
    quantity: Quantity
    unit: Unit = ""
    unit_price: Price
    discount_percent: Percent = "0"
    tax_percent: Percent = "0"
    discount_amount: Price | None = Field(
        default=None, exclude_if=lambda value: value is None,
        description="Fixed discount for the entire line in invoice currency.",
    )
    tax_inclusive: bool = Field(
        default=False, exclude_if=lambda value: not value,
        description="The unit price includes tax. Defaults to tax-exclusive pricing.",
    )

    @field_validator("quantity")
    @classmethod
    def positive(cls, value: str) -> str:
        if Decimal(value) <= 0:
            raise ValueError("Quantity must be positive")
        return value


class InvoiceDraftInput(StrictModel):
    currency: MarketCurrency
    items: Annotated[list[InvoiceLineInput], Field(min_length=1, max_length=100)]
    issue_date: IsoDate | None = None
    due_date: IsoDate | None = None
    terms: OptionalText = ""
    notes: OptionalText = ""

class LineTotal(StrictModel):
    gross: str
    discount: str
    net: str
    tax: str
    total: str


class InvoiceTotals(StrictModel):
    currency: MarketCurrency
    lines: list[LineTotal]
    subtotal: str
    discount_total: str
    taxable_total: str
    tax_total: str
    total: str
    kind: Literal["provisional"] = "provisional"


class TotalsError(ValueError):
    pass


def compute_totals(draft: InvoiceDraftInput) -> InvoiceTotals:
    cur = draft.currency
    if draft.issue_date and draft.due_date and draft.due_date < draft.issue_date:
        raise TotalsError("Due date cannot be before the issue date")
    lines: list[LineTotal] = []
    subtotal = discount_total = taxable = tax_total = Decimal(0)
    for item in draft.items:
        price = Decimal(item.unit_price)
        if price != money(price, cur):
            raise TotalsError(f"{cur} prices allow {MINOR_UNITS[cur]} decimal places")
        gross = money(Decimal(item.quantity) * price, cur)
        percent_discount = Decimal(item.discount_percent)
        discount = money(gross * percent_discount / HUNDRED, cur)
        if item.discount_amount is not None:
            fixed = Decimal(item.discount_amount)
            if percent_discount or fixed > gross or fixed != money(fixed, cur):
                raise TotalsError("Invalid fixed line discount")
            discount = money(fixed, cur)
        discounted = gross - discount
        tax_rate = Decimal(item.tax_percent)
        if item.tax_inclusive:
            tax = money(discounted * tax_rate / (HUNDRED + tax_rate), cur)
            net = discounted - tax
        else:
            net = discounted
            tax = money(net * tax_rate / HUNDRED, cur)
        lines.append(LineTotal(gross=str(gross), discount=str(discount), net=str(net),
                               tax=str(tax), total=str(net + tax)))
        subtotal += gross
        discount_total += discount
        taxable += net
        tax_total += tax
    total = taxable + tax_total
    if total > MAX_TOTAL:
        raise TotalsError("Invoice total exceeds the supported maximum")
    q = quantum(cur)
    return InvoiceTotals(currency=cur, lines=lines, subtotal=str(subtotal.quantize(q)),
                         discount_total=str(discount_total.quantize(q)),
                         taxable_total=str(taxable.quantize(q)),
                         tax_total=str(tax_total.quantize(q)), total=str(total.quantize(q)))


# ---- Issuance ---------------------------------------------------------------------------

NUMBER_PREFIX = re.compile(r"^[A-Z]{2,6}$")


@dataclass(frozen=True)
class IssuedInvoice:
    """Immutable snapshot. Corrections are new credit/void records, never edits."""
    id: str
    workspace_id: str
    client_id: str
    number: str
    currency: str
    total_minor: int
    issue_date: date
    due_date: date
    issued_at: datetime
    snapshot_json: str
    snapshot_sha256: str
    lifecycle: Literal["issued", "void"] = "issued"


def format_number(prefix: str, sequence: int) -> str:
    if not NUMBER_PREFIX.fullmatch(prefix) or not 1 <= sequence <= 99_999_999:
        raise ValueError("Invalid invoice numbering")
    return f"{prefix}-{sequence:04d}"


def issue(*, invoice_id: str, workspace_id: str, client_id: str, prefix: str, sequence: int,
          draft: InvoiceDraftInput, issued_at: datetime, seller: dict[str, str],
          customer: dict[str, str]) -> IssuedInvoice:
    """Build the canonical snapshot. The caller allocates ``sequence`` atomically."""
    if issued_at.tzinfo is None:
        raise ValueError("issued_at must be timezone-aware")
    if draft.currency not in ISSUANCE_CURRENCIES:
        raise TotalsError("Currency is outside the reviewed issuance scope")
    if draft.issue_date is None or draft.due_date is None:
        raise TotalsError("Issue and due dates are required to issue an invoice")
    totals = compute_totals(draft)
    number = format_number(prefix, sequence)
    snapshot = {"number": number, "workspace_id": workspace_id, "client_id": client_id,
                "seller": seller, "customer": customer, "draft": draft.model_dump(mode="json"),
                "totals": totals.model_dump(mode="json"), "issued_at": issued_at.isoformat()}
    canonical = json.dumps(snapshot, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return IssuedInvoice(id=invoice_id, workspace_id=workspace_id, client_id=client_id,
                         number=number, currency=draft.currency,
                         total_minor=to_minor(Decimal(totals.total), draft.currency),
                         issue_date=draft.issue_date, due_date=draft.due_date, issued_at=issued_at,
                         snapshot_json=canonical,
                         snapshot_sha256=hashlib.sha256(canonical.encode()).hexdigest())


PaymentStatus = Literal["unpaid", "partially_paid", "paid", "overpaid"]


def payment_status(total_minor: int, paid_minor: int) -> PaymentStatus:
    if paid_minor <= 0:
        return "unpaid"
    if paid_minor < total_minor:
        return "partially_paid"
    return "paid" if paid_minor == total_minor else "overpaid"


def is_overdue(*, lifecycle: str, due_date: date, outstanding_minor: int, today: date) -> bool:
    """Derived, never stored: overlaps partial payment by design."""
    return lifecycle == "issued" and outstanding_minor > 0 and today > due_date
