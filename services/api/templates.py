"""Verified catalog; private operations fail closed without trusted identity."""
import json
from collections import Counter
from decimal import ROUND_HALF_UP, Decimal
from hashlib import sha256
from pathlib import Path
from typing import Annotated, Literal, Self

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from pydantic import Field, StringConstraints, model_validator

from .auth import Identity, PublicIdentity, VerifiedPrincipal, require_fixture
from .design_pdf import render_design
from .domain import (
    ApiErrorDetail,
    DraftQuote,
    Line,
    MarketCurrency,
    StrictModel,
    calculate,
    quantum,
)
from .draft_snapshots import DraftContent, DraftParty
from .invoice_words import amount_of, day_of, file_name, name_of, sums_of, title_of
from .invoicing import TotalsError, compute_totals
from .pdf_document import Orientation, PdfDocument, PdfUnavailable, UnsupportedPdf, render_document

ROOT = Path(__file__).resolve().parents[2] / "contracts" / "templates"
MANIFEST_SHA = "35bf4cc96fe2faced228feeb2e0a385a8458dd268b261a24a5b1f7f175379e4a"
raw = (ROOT / "source-manifest.json").read_bytes()
if sha256(raw).hexdigest() != MANIFEST_SHA:
    raise RuntimeError("Template manifest integrity failure")

STANDARD_ID = "VAY-001"


class Source(StrictModel):
    id: str
    number: int
    name: str
    page: int
    position: int
    tier: Literal["free", "premium"]
    status: Literal["proposed_free_launch", "priority_premium_candidate", "future_premium_candidate"]
    requires_paid_entitlement: bool
    production_ready: Literal[False]


class Design(StrictModel):
    layout: Literal["classic", "editorial", "luxury", "sidebar", "geometric"]
    accent: Annotated[str, StringConstraints(pattern=r"^#[0-9A-F]{6}$")]


class Registry(StrictModel):
    version: Literal[1]
    source_manifest_sha256: str
    designs: dict[str, Design]


source = [Source.model_validate(x) for x in json.loads(raw)["templates"]]
registry = Registry.model_validate_json((ROOT / "designs.json").read_text())
if (
    registry.source_manifest_sha256 != MANIFEST_SHA
    or len(source) != 100
    or {x.id for x in source} != {f"VAY-{n:03}" for n in range(1, 101)}
    or Counter(x.status for x in source) != {
        "proposed_free_launch": 10, "priority_premium_candidate": 20,
        "future_premium_candidate": 70,
    }
    or any(x.requires_paid_entitlement != (x.tier == "premium") for x in source)
    or set(registry.designs) != {
        x.id for x in source if x.status != "future_premium_candidate"
    }
):
    raise RuntimeError("Invalid template catalog policy")
AVAILABLE = {x.id: x for x in source if x.id in registry.designs}


Text = Annotated[str, StringConstraints(min_length=1, max_length=120, pattern=r"^[ -~]+$")]
Notes = Annotated[str, StringConstraints(max_length=500, pattern=r"^[ -~]*$")]


class InvoiceLine(Line):
    description: Text


class InvoiceDraft(StrictModel):
    seller: Text
    client: Text
    reference: Text
    currency: MarketCurrency
    items: Annotated[list[InvoiceLine], Field(min_length=1, max_length=50)]
    tax_basis_points: Annotated[int, Field(ge=0, le=10000)] = 0
    notes: Notes = ""

    def quote(self) -> DraftQuote:
        return DraftQuote(currency=self.currency, items=list(self.items))

    @model_validator(mode="after")
    def validate_quote(self) -> Self:
        self.quote()
        return self


class Selection(StrictModel):
    id: str
    name: str
    tier: Literal["free", "premium"]
    design: Design
    can_apply: bool


class Catalog(StrictModel):
    templates: list[Selection]
    future_count: Literal[70] = 70
    mode: Literal["draft-only"] = "draft-only"


class Preview(StrictModel):
    template: Selection
    orientation: Orientation
    draft: InvoiceDraft
    line_totals: list[str]
    subtotal: str
    tax: str
    total: str


def requires_paid_plan(entry: Source) -> bool:
    # The original catalog describes proposed launch designs. It remains intact
    # for snapshot decoding. Only Standard is included in the current Free plan.
    return entry.id != STANDARD_ID


def selection(entry: Source, user: VerifiedPrincipal | None) -> Selection:
    paid = requires_paid_plan(entry)
    return Selection(id=entry.id, name=entry.name, tier="premium" if paid else "free",
                     design=registry.designs[entry.id],
                     can_apply=user is not None and (not paid or user.premium))


def entry_for(template_id: str) -> Source:
    entry = AVAILABLE.get(template_id)
    if entry is None:
        raise HTTPException(404, "Template unavailable")
    return entry


def authorize(entry: Source, user: VerifiedPrincipal | None) -> None:
    if user is None:
        raise HTTPException(401, "Verified workspace session required")
    if requires_paid_plan(entry) and not user.premium:
        raise HTTPException(403, "Active premium subscription required")


def make_preview(entry: Source, draft: InvoiceDraft, orientation: Orientation,
                 user: VerifiedPrincipal | None) -> Preview:
    quote = calculate(draft.quote())
    subtotal = Decimal(quote.subtotal)
    tax = (subtotal * Decimal(draft.tax_basis_points) / Decimal(10000)).quantize(
        quantum(draft.currency), rounding=ROUND_HALF_UP)
    return Preview(template=selection(entry, user), orientation=orientation, draft=draft,
                   line_totals=quote.line_totals, subtotal=quote.subtotal,
                   tax=str(tax), total=str(subtotal + tax))


def fictional_draft() -> InvoiceDraft:
    return InvoiceDraft(seller="Example Studio", client="Example Client",
                        reference="SAMPLE-001", currency="PHP",
                        items=[InvoiceLine(description="Design consultation", quantity="2",
                                           unit_price="1500.00"),
                               InvoiceLine(description="Project documentation", quantity="1",
                                           unit_price="750.00")],
                        notes="Sample only.")


def render_pdf(preview: Preview) -> bytes:
    draft = preview.draft
    return render_document(PdfDocument(
        preview.orientation, preview.template.name, preview.template.design.layout,
        preview.template.design.accent, draft.seller, draft.client,
        [("Reference: " + draft.reference, "Currency: " + draft.currency)],
        ("Description", "Qty", "Unit price", "Amount"), (.42, .14, .22, .22),
        [(line.description, line.quantity, line.unit_price, total)
         for line, total in zip(draft.items, preview.line_totals, strict=True)],
        [("Subtotal", draft.currency + " " + preview.subtotal),
         ("Manual tax", draft.currency + " " + preview.tax),
         ("Total due", draft.currency + " " + preview.total)],
        [("Notes", draft.notes or "No additional notes.")],
    ))


def _party_text(party: DraftParty | None, fallback_name: str = "") -> str:
    if party is None:
        return fallback_name
    details = [party.name or fallback_name, party.address, party.email, party.phone, party.website]
    if party.tax_id:
        details.append("Tax ID: " + party.tax_id)
    return "\n".join(filter(None, details))


def complete_document(entry: Source, draft: DraftContent, orientation: Orientation) -> PdfDocument:
    invoice = draft.invoice
    totals = compute_totals(invoice)
    digits = len(totals.total.partition(".")[2])
    style = registry.designs[entry.id]
    rows: list[tuple[str, ...]] = []
    for line, total in zip(invoice.items, totals.lines, strict=True):
        descriptions = [line.description]
        if line.unit:
            descriptions.append("Unit: " + line.unit)
        if line.discount_amount is not None:
            descriptions.append("Fixed discount")
        elif Decimal(line.discount_percent):
            descriptions.append("Discount at " + line.discount_percent + "%")
        if Decimal(line.tax_percent) or line.tax_inclusive:
            mode = "Tax included at " if line.tax_inclusive else "Tax at "
            descriptions.append(mode + line.tax_percent + "%")
        rows.append(("\n".join(descriptions), line.quantity, *(amount_of(value, digits) for value in
                     (line.unit_price, total.discount, total.tax, total.total))))
    details = [
        (f"Invoice number: {draft.draft_number}" if draft.draft_number else "",
         f"Reference: {draft.reference}" if draft.reference else ""),
        (f"Invoice date: {day_of(invoice.issue_date)}", f"Due date: {day_of(invoice.due_date)}"),
        (f"Currency: {invoice.currency}", ""),
    ]
    presentation = draft.presentation
    seller = _party_text(draft.sender)
    if presentation:
        label = presentation.sender_label
        if draft.sender and draft.sender.name == label:
            label = ""
        seller = "\n".join(filter(None, (label, seller, presentation.tagline)))
    sections = [("Terms", invoice.terms), ("Terms & policies", draft.policies or ""), ("Notes", invoice.notes),
                ("Payment instructions", draft.payment_instructions or "")]
    sections.extend((draft.custom_fields or {}).items())
    amounts = [(label, f"{'-' if label == 'Discount' else ''}{invoice.currency} {amount_of(value, digits)}")
               for label, value in (*sums_of(draft, totals), ("Total due", totals.total))]
    return PdfDocument(
        orientation, entry.name, style.layout, style.accent, seller,
        _party_text(draft.customer, draft.client_name), details,
        ("Description", "Qty", "Unit price", "Discount", "Tax", "Amount"),
        (.32, .10, .145, .145, .125, .165), rows,
        amounts,
        [(label, value) for label, value in sections if value],
        logo_png=presentation.logo_png if presentation else None,
        mark=(draft.sender.name if draft.sender else "") or (presentation.sender_label if presentation else ""),
        embedded_typeface=True, title=title_of(draft), name=name_of(draft),
    )


router = APIRouter(prefix="/api/v1/templates", tags=["draft templates"])


@router.get("", operation_id="listTemplates")
def catalog(user: PublicIdentity) -> Catalog:
    return Catalog(templates=[selection(x, user) for x in AVAILABLE.values()])


@router.get("/{template_id}/preview", operation_id="previewTemplate", dependencies=[Depends(require_fixture)])
def preview_template(template_id: str, user: Identity,
                     orientation: Orientation = "portrait") -> Preview:
    return make_preview(entry_for(template_id), fictional_draft(), orientation, user)


@router.post("/{template_id}/apply", operation_id="applyTemplate")
def apply_template(template_id: str, user: Identity) -> Selection:
    entry = entry_for(template_id)
    authorize(entry, user)
    return selection(entry, user)


def pdf_response(pdf: bytes, name: str = "invoice.pdf") -> Response:
    return Response(pdf, media_type="application/pdf", headers={
        "Content-Disposition": f'attachment; filename="{name}"',
        "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
    })


@router.get("/{template_id}/sample.pdf", operation_id="sampleTemplatePdf", dependencies=[Depends(require_fixture)],
            responses={200: {"content": {"application/pdf": {}}}}, response_class=Response)
def sample_pdf(template_id: str, user: Identity,
               orientation: Orientation = "portrait") -> Response:
    entry = entry_for(template_id)
    if requires_paid_plan(entry):
        authorize(entry, user)
    return pdf_response(render_pdf(make_preview(entry, fictional_draft(), orientation, user)))


def render_draft(draft: DraftContent, user: VerifiedPrincipal | None, entry: Source, orientation: Orientation,
                 *, repeatable: bool = False) -> bytes:
    """The one way a complete draft becomes a PDF, whether it is downloaded or emailed."""
    if draft.presentation and (saved := draft.presentation.catalog_template):
        authorize(entry_for(saved.id), user)
        if saved.id != entry.id or saved.orientation != orientation:
            raise HTTPException(422, "Use the design and orientation shown in the invoice")
    design = draft.presentation.design if draft.presentation else None
    if (design or draft.payment_methods) and (user is None or not user.premium):
        raise HTTPException(403, "Active premium subscription required")
    if design and (entry.id != STANDARD_ID or orientation != "portrait"):
        raise HTTPException(422, "Use the design and orientation shown in the invoice")
    try:
        if design:
            return render_design(draft, design, repeatable=repeatable)
        return render_document(complete_document(entry, draft, orientation), repeatable=repeatable)
    except TotalsError:
        raise HTTPException(422, "Invalid invoice totals") from None
    except UnsupportedPdf as exc:
        raise HTTPException(422, str(exc)) from None
    except PdfUnavailable:
        raise HTTPException(503, "PDF export temporarily unavailable") from None


def _authorize_draft_export(template_id: str, user: Identity) -> Source:
    entry = entry_for(template_id)
    authorize(entry, user)
    return entry


@router.post("/{template_id}/draft.pdf", operation_id="exportDraftPdf", responses={
    200: {"content": {"application/pdf": {"schema": {"type": "string", "format": "binary"}}}},
    **{
        code: {"description": description, "model": ApiErrorDetail}
        for code, description in {
            401: "Verified workspace session required",
            403: "Active premium subscription required for the selected design",
            404: "Template unavailable",
            413: "Draft exceeds the upload limit",
            415: "JSON required",
            422: "Invalid draft, or use browser print for this text or design",
            503: "PDF export temporarily unavailable",
        }.items()
    },
}, response_class=Response)
def draft_pdf(draft: DraftContent | InvoiceDraft, user: Identity,
              entry: Annotated[Source, Depends(_authorize_draft_export)],
              orientation: Orientation = "portrait") -> Response:
    """Export the PDF of a complete invoice, or of the simple form that older apps send."""
    if isinstance(draft, InvoiceDraft):
        return pdf_response(render_pdf(make_preview(entry, draft, orientation, user)))

    return pdf_response(render_draft(draft, user, entry, orientation), file_name(draft))
