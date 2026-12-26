"""The person's own invoices with what is still open on each, and the number the next one starts with."""
from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import AwareDatetime, ConfigDict, Field, StringConstraints, TypeAdapter

from .auth import require_subscription
from .client_profiles import State, Today, invoice_state
from .domain import ApiErrorDetail, IsoDate, StrictModel
from .draft_persistence import _actor
from .invoicing import money
from .personal_drafts import PersonalOwner, storage

PAGE = 50

router = APIRouter(prefix="/api/v1/personal/invoices", dependencies=[Depends(require_subscription)], responses={
    401: {"model": ApiErrorDetail, "description": "A verified bearer session is required"},
    403: {"model": ApiErrorDetail, "description": "An active personal plan and required MFA are required"},
    503: {"model": ApiErrorDetail, "description": "Complete draft storage is unavailable"},
})

Listed = Literal["all", "open", "overdue", "paid", "archived"]
Find = Annotated[str, StringConstraints(strip_whitespace=True, max_length=80, pattern=r"^[^\x00-\x1f\x7f]*$")]


class ListedInvoice(StrictModel):
    """`id` is the newest save, the one to open. `root_id` stays the same however often the invoice is saved."""

    id: UUID
    root_id: UUID
    number: str | None
    client_id: UUID | None
    client_name: str
    issue_date: IsoDate
    due_date: IsoDate
    currency: str
    total: str
    balance: str
    state: State
    saved_at: AwareDatetime


class InvoicePage(StrictModel):
    invoices: Annotated[list[ListedInvoice], Field(max_length=PAGE)]
    next: UUID | None = Field(description="Ask for the next page with after=")


class NextInvoiceNumber(StrictModel):
    number: str = Field(description="Empty when the last number has no room left to count on")


class _Row(StrictModel):
    model_config = ConfigDict(strict=False)

    id: UUID
    root_id: UUID
    number: str | None
    client_id: UUID | None
    client_name: str
    issue_date: date
    due_date: date
    currency: str
    total: Decimal
    paid: Decimal
    saved_at: AwareDatetime
    archived: bool

    def shown(self, today: date) -> ListedInvoice:
        def amount(value: Decimal) -> str:
            return str(money(value, self.currency))
        return ListedInvoice(
            id=self.id, root_id=self.root_id, number=self.number, client_id=self.client_id, client_name=self.client_name,
            issue_date=self.issue_date, due_date=self.due_date, currency=self.currency, total=amount(self.total),
            balance=amount(max(self.total - self.paid, Decimal(0))), saved_at=self.saved_at,
            state=invoice_state(self.total, self.paid, self.due_date, self.archived, today))


_ROWS = TypeAdapter(list[_Row])


@router.get("", operation_id="listInvoices", responses={404: {"model": ApiErrorDetail, "description": "The last invoice of the page before is gone"}})
def listed(today: Today, actor: PersonalOwner, state: Listed = "all", find: Find = "",
           after: Annotated[UUID | None, Query(description="The last invoice of the page before")] = None) -> InvoicePage:
    """Newest first. A search looks at the client's name and the invoice number."""
    with storage() as db:
        row = db.execute("select vayad_private.read_invoices(%s, %s, %s, %s, %s, %s, %s, %s)",
                         (*_actor(actor), state, today, find, after, PAGE + 1)).fetchone()
    if row is None or row[0] is None:
        raise HTTPException(404, "Your invoices changed. Open the list again.")
    found = _ROWS.validate_python(row[0])
    page = found[:PAGE]
    return InvoicePage(invoices=[invoice.shown(today) for invoice in page], next=page[-1].id if len(found) > PAGE else None)


@router.get("/next-number", operation_id="readNextInvoiceNumber")
def next_number(actor: PersonalOwner) -> NextInvoiceNumber:
    """One more than the highest number written the same way as the newest one. Nothing is reserved until it is saved."""
    with storage() as db:
        row = db.execute("select vayad_private.read_next_invoice_number(%s, %s, %s)", _actor(actor)).fetchone()
    return NextInvoiceNumber.model_validate({"number": row[0] or "" if row else ""})
