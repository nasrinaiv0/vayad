"""Verified catalog; private operations fail closed without trusted identity."""
import json
from collections import Counter
from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal
from hashlib import sha256
from html import escape
from io import BytesIO
from pathlib import Path
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import Response
from pydantic import Field, StringConstraints
from reportlab.lib import colors  # type: ignore[import-untyped]
from reportlab.lib.pagesizes import A4, landscape  # type: ignore[import-untyped]
from reportlab.lib.styles import ParagraphStyle  # type: ignore[import-untyped]
from reportlab.platypus import (  # type: ignore[import-untyped]
    KeepTogether,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

from .domain import CENT, Currency, DraftQuote, Line, StrictModel, calculate

ROOT = Path(__file__).resolve().parents[2] / "contracts" / "templates"
MANIFEST_SHA = "35bf4cc96fe2faced228feeb2e0a385a8458dd268b261a24a5b1f7f175379e4a"
raw = (ROOT / "source-manifest.json").read_bytes()
if sha256(raw).hexdigest() != MANIFEST_SHA:
    raise RuntimeError("Template manifest integrity failure")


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


@dataclass(frozen=True)
class VerifiedPrincipal:
    """Server adapter only. Must verify identity, workspace, revocation and billing."""
    subject: str
    workspace: str
    premium: bool
    role: Literal["owner", "admin", "member", "viewer"] | None = None
    session_id: str | None = None
    assurance: Literal["aal1", "aal2"] | None = None


def principal(request: Request) -> VerifiedPrincipal | None:
    value = getattr(request.state, "verified_principal", None)
    if isinstance(value, VerifiedPrincipal) and value.subject and value.workspace:
        return value
    return None


Identity = Annotated[VerifiedPrincipal | None, Depends(principal)]
Orientation = Literal["portrait", "landscape"]
Text = Annotated[str, StringConstraints(min_length=1, max_length=120, pattern=r"^[ -~]+$")]
Notes = Annotated[str, StringConstraints(max_length=500, pattern=r"^[ -~]*$")]


class InvoiceLine(Line):
    description: Text


class InvoiceDraft(StrictModel):
    seller: Text
    client: Text
    reference: Text
    currency: Currency
    items: Annotated[list[InvoiceLine], Field(min_length=1, max_length=50)]
    tax_basis_points: Annotated[int, Field(ge=0, le=10000)] = 0
    notes: Notes = ""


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


def selection(entry: Source, user: VerifiedPrincipal | None) -> Selection:
    return Selection(id=entry.id, name=entry.name, tier=entry.tier,
                     design=registry.designs[entry.id],
                     can_apply=user is not None and (entry.tier == "free" or user.premium))


def entry_for(template_id: str) -> Source:
    entry = AVAILABLE.get(template_id)
    if entry is None:
        raise HTTPException(404, "Template unavailable")
    return entry


def authorize(entry: Source, user: VerifiedPrincipal | None) -> None:
    if user is None:
        raise HTTPException(401, "Verified workspace session required")
    if entry.tier == "premium" and not user.premium:
        raise HTTPException(403, "Active premium subscription required")


def make_preview(entry: Source, draft: InvoiceDraft, orientation: Orientation,
                 user: VerifiedPrincipal | None) -> Preview:
    quote = calculate(DraftQuote(currency=draft.currency, items=[
        Line(quantity=x.quantity, unit_price=x.unit_price) for x in draft.items
    ]))
    subtotal = Decimal(quote.subtotal)
    tax = (subtotal * Decimal(draft.tax_basis_points) / Decimal(10000)).quantize(
        CENT, rounding=ROUND_HALF_UP)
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
                        notes="Sample only. Not a tax invoice.")


def render_pdf(preview: Preview) -> bytes:
    """Bounded text-only export: no external assets or user markup."""
    buf = BytesIO()
    doc = SimpleDocTemplate(
        buf, pagesize=A4 if preview.orientation == "portrait" else landscape(A4),
        leftMargin=42, rightMargin=42, topMargin=42, bottomMargin=42,
        title="Vayad draft invoice", author="Vayad")
    accent = colors.HexColor(preview.template.design.accent)
    layout = preview.template.design.layout
    pale = colors.HexColor("#F0F3F7")
    base = ParagraphStyle("body", fontName="Helvetica", fontSize=10, leading=15,
                          textColor=colors.HexColor("#182333"), splitLongWords=True)
    heading = ParagraphStyle("heading", parent=base,
                             fontName="Times-Roman" if layout in ("editorial", "luxury")
                             else "Helvetica", fontSize=29, leading=35, textColor=accent)
    small = ParagraphStyle("small", parent=base, fontSize=9)
    white = ParagraphStyle("white", parent=base, fontName="Helvetica-Bold",
                           textColor=colors.white)
    number = ParagraphStyle("number", parent=base, alignment=2)

    def p(text: str, style: ParagraphStyle = base) -> Paragraph:
        return Paragraph(escape(text), style)

    def table(rows: list[list[Paragraph]], widths: list[float],
              commands: list[tuple], repeat: int = 0) -> Table:  # type: ignore[type-arg]
        result = Table(rows, colWidths=widths, repeatRows=repeat, hAlign="LEFT")
        result.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"),
                                    ("TOPPADDING", (0, 0), (-1, -1), 9),
                                    ("BOTTOMPADDING", (0, 0), (-1, -1), 9)] + commands))
        return result

    d = preview.draft
    width = doc.width
    story = []
    if layout in ("luxury", "geometric", "sidebar"):
        story.extend([table([[p("VAYAD  /  " + preview.template.name.upper(), white)]],
                            [width], [("BACKGROUND", (0, 0), (-1, -1), accent)]),
                      Spacer(1, 18)])
    story.extend([p("INVOICE / DRAFT", heading), p("PROVISIONAL | NOT A TAX INVOICE", small),
                  Spacer(1, 18)])
    story.extend([table([[p("FROM", small), p("BILL TO", small)],
                         [p(d.seller), p(d.client)],
                         [p("Reference: " + d.reference), p("Currency: " + d.currency)]],
                        [width / 2, width / 2],
                        [("BACKGROUND", (0, 0), (-1, -1), pale)]), Spacer(1, 22)])
    rows = [[p(x, white) for x in ("Description", "Qty", "Unit price", "Amount")]]
    for line, amount in zip(d.items, preview.line_totals, strict=True):
        rows.append([p(line.description), p(line.quantity, number),
                     p(line.unit_price, number), p(amount, number)])
    story.extend([table(rows, [width * x for x in (.42, .14, .22, .22)],
                        [("BACKGROUND", (0, 0), (-1, 0), accent),
                         ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, pale])], 1),
                  Spacer(1, 20)])
    totals = table([[p("Subtotal"), p(d.currency + " " + preview.subtotal, number)],
                    [p("Manual tax"), p(d.currency + " " + preview.tax, number)],
                    [p("Draft total", white), p(d.currency + " " + preview.total, white)]],
                   [width * .5, width * .5],
                   [("BACKGROUND", (0, -1), (-1, -1), accent)])
    story.extend([KeepTogether([totals]), Spacer(1, 18), p("Notes", small),
                  p(d.notes or "No additional notes.")])
    doc.build(story)
    return buf.getvalue()


router = APIRouter(prefix="/api/v1/templates", tags=["draft templates"])


@router.get("", operation_id="listTemplates")
def catalog(user: Identity) -> Catalog:
    return Catalog(templates=[selection(x, user) for x in AVAILABLE.values()])


@router.get("/{template_id}/preview", operation_id="previewTemplate")
def preview_template(template_id: str, user: Identity,
                     orientation: Orientation = "portrait") -> Preview:
    return make_preview(entry_for(template_id), fictional_draft(), orientation, user)


@router.post("/{template_id}/apply", operation_id="applyTemplate")
def apply_template(template_id: str, user: Identity) -> Selection:
    entry = entry_for(template_id)
    authorize(entry, user)
    return selection(entry, user)


def pdf_response(preview: Preview) -> Response:
    return Response(render_pdf(preview), media_type="application/pdf", headers={
        "Content-Disposition": 'attachment; filename="vayad-draft.pdf"',
        "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
    })


@router.get("/{template_id}/sample.pdf", operation_id="sampleTemplatePdf",
            responses={200: {"content": {"application/pdf": {}}}}, response_class=Response)
def sample_pdf(template_id: str, user: Identity,
               orientation: Orientation = "portrait") -> Response:
    entry = entry_for(template_id)
    if entry.tier == "premium":
        authorize(entry, user)
    return pdf_response(make_preview(entry, fictional_draft(), orientation, user))


@router.post("/{template_id}/draft.pdf", operation_id="exportDraftPdf",
             responses={200: {"content": {"application/pdf": {}}}}, response_class=Response)
def draft_pdf(template_id: str, draft: InvoiceDraft, user: Identity,
              orientation: Orientation = "portrait") -> Response:
    entry = entry_for(template_id)
    authorize(entry, user)
    return pdf_response(make_preview(entry, draft, orientation, user))
