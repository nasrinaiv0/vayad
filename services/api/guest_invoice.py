"""One Standard PDF without a sign-in. No saved invoice, account, paid design or share action."""
import hmac
from datetime import date, timedelta
from hashlib import sha256
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from psycopg import Error
from pydantic import UUID4, Field, Strict, StringConstraints, field_validator

from .domain import ApiErrorDetail, IsoDate, Line, MarketCurrency, StrictModel
from .draft_persistence import draft_database
from .draft_snapshots import DraftContent, DraftParty
from .invoice_words import file_name
from .invoicing import (
    InvoiceDraftInput,
    InvoiceLineInput,
    InvoiceTotals,
    Percent,
    SafeText,
    compute_totals,
)
from .personal_drafts import configured_database_url
from .public_pages import public_page
from .templates import STANDARD_ID, entry_for, pdf_response, render_draft

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120, pattern=r"^[^\x00-\x1f\x7f]+$")]
Number = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80, pattern=r"^[^\x00-\x1f\x7f]+$")]


class GuestItem(Line):
    description: SafeText


class GuestInvoice(StrictModel):
    sender: Name
    client: Name
    number: Number
    issue_date: IsoDate
    payment_terms_days: Literal[0, 7, 14, 30, 60]
    currency: MarketCurrency
    items: Annotated[list[GuestItem], Field(min_length=1, max_length=10)]
    tax_percent: Percent = "0"

    @field_validator("payment_terms_days", mode="before")
    @classmethod
    def integer_days(cls, value: object) -> int:
        if type(value) is not int:
            raise ValueError("Use whole days")
        return value

    @field_validator("issue_date", mode="before")
    @classmethod
    def calendar_date(cls, value: object) -> date:
        if not isinstance(value, str) or date.fromisoformat(value).isoformat() != value:
            raise ValueError("Use a calendar date")
        return date.fromisoformat(value)

    def content(self) -> DraftContent:
        try:
            due = self.issue_date + timedelta(days=self.payment_terms_days)
            details = InvoiceDraftInput(
                currency=self.currency, issue_date=self.issue_date, due_date=due,
                items=[InvoiceLineInput(description=row.description, quantity=row.quantity,
                                        unit_price=row.unit_price, tax_percent=self.tax_percent) for row in self.items],
            )
            return DraftContent(client_name=self.client, sender=DraftParty(name=self.sender),
                                draft_number=self.number, payment_terms_days=self.payment_terms_days, invoice=details)
        except (ValueError, OverflowError):
            raise HTTPException(422, "Check the dates and amounts for this currency.") from None


class GuestReview(StrictModel):
    due_date: date
    totals: InvoiceTotals


class GuestDownload(StrictModel):
    guest_id: Annotated[UUID4, Strict(False)]
    invoice: GuestInvoice


def signed_out(request: Request) -> None:
    # No silent downgrade from a rejected or expired account. No template or workspace selectors.
    if "authorization" in request.headers or "x-vayad-workspace" in request.headers:
        raise HTTPException(403, "Use the signed-in invoice editor.")
    if request.query_params:
        raise HTTPException(422, "Guest invoices use the Standard design.")


router = APIRouter(prefix="/api/v1/guest", tags=["guest invoice"],
                   dependencies=[Depends(signed_out), Depends(public_page)],
                   responses={code: {"description": meaning, "model": ApiErrorDetail} for code, meaning in {
                       403: "An account header was supplied", 413: "Invoice exceeds the size limit",
                       415: "JSON required", 422: "Invalid invoice", 429: "Retry after one minute",
                   }.items()})


@router.post("/review", operation_id="reviewGuestInvoice")
def review(invoice: GuestInvoice) -> GuestReview:
    details = invoice.content().invoice
    try:
        return GuestReview(due_date=details.due_date or invoice.issue_date, totals=compute_totals(details))
    except ValueError:
        raise HTTPException(422, "Check the amounts for this currency.") from None


@router.post("/invoice.pdf", operation_id="downloadGuestInvoice", response_class=Response, responses={
    200: {"content": {"application/pdf": {"schema": {"type": "string", "format": "binary"}}}},
    409: {"model": ApiErrorDetail, "description": "This installation has already made a different PDF"},
    503: {"model": ApiErrorDetail, "description": "Guest download unavailable"},
})
def download(body: GuestDownload) -> Response:
    content = body.invoice.content()
    unavailable = "The PDF is temporarily unavailable. Try again."
    url = configured_database_url()
    if not url:
        raise HTTPException(503, unavailable)

    # A different random installation secret produces an unrelated digest even for an identical invoice.
    key = body.guest_id.bytes
    document = hmac.digest(key, body.invoice.model_dump_json().encode("utf-8"), "sha256")
    try:
        with draft_database(url) as db:
            result = db.execute("select vayad_private.claim_guest_pdf(%s,%s)", (sha256(key).digest(), document)).fetchone()
            if result == (False,):
                raise HTTPException(409, "Sign in to make another invoice.")
            if result != (True,):
                raise HTTPException(503, unavailable)
            # Keep rendering inside the transaction. On a PDF error the guest still has their download.
            pdf = render_draft(content, None, entry_for(STANDARD_ID), "portrait", repeatable=True)
            return pdf_response(pdf, file_name(content))
    except Error:
        raise HTTPException(503, unavailable) from None
