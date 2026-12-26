"""Bounded, non-networked ReportLab rendering shared by both draft contracts."""
from __future__ import annotations

from base64 import b64decode
from collections.abc import Sequence
from dataclasses import dataclass
from functools import cache
from hashlib import sha256
from html import escape
from io import BytesIO
from pathlib import Path
from threading import Lock
from typing import Literal
from unicodedata import bidirectional, category, normalize

from reportlab.lib import colors  # type: ignore[import-untyped]
from reportlab.lib.pagesizes import A4, landscape  # type: ignore[import-untyped]
from reportlab.lib.styles import ParagraphStyle  # type: ignore[import-untyped]
from reportlab.pdfbase import pdfmetrics  # type: ignore[import-untyped]
from reportlab.pdfbase.ttfonts import TTFont  # type: ignore[import-untyped]
from reportlab.pdfgen.canvas import Canvas  # type: ignore[import-untyped]
from reportlab.platypus import (  # type: ignore[import-untyped]
    Image,
    KeepTogether,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)
from reportlab.platypus.doctemplate import LayoutError  # type: ignore[import-untyped]

from .draft_snapshots import PNG_PREFIX

Orientation = Literal["portrait", "landscape"]
FONT_FILE = Path(__file__).resolve().parents[2] / "contracts/templates/fonts/NotoSans-Regular.ttf"
FONT_SHA256 = "89c3c497f618fdaa0b2d1e98fef93582f28c71debd2c4a8cdf41f190ced2909d"
EMBEDDED_FONT = "VayadDraftNotoSans"
FONT_LOCK = Lock()
MAX_PDF_BYTES = 1_000_000
MAX_PDF_PAGES = 60


class UnsupportedPdf(ValueError):
    """The available font or layout cannot represent the whole invoice."""


def check_length(canvas: Canvas) -> None:
    """Stops a draft of nothing but empty lines, which would keep the service busy for seconds."""
    if canvas.getPageNumber() > MAX_PDF_PAGES:
        raise UnsupportedPdf(f"Shorten this invoice to {MAX_PDF_PAGES} pages or fewer")


class PdfUnavailable(RuntimeError):
    """The safe renderer is busy or its font failed integrity checks."""


@dataclass(frozen=True)
class PdfDocument:
    orientation: Orientation
    template_name: str
    layout: str
    accent: str
    seller: str
    customer: str
    details: list[tuple[str, str]]
    columns: tuple[str, ...]
    widths: tuple[float, ...]
    rows: list[tuple[str, ...]]
    totals: list[tuple[str, str]]
    sections: list[tuple[str, str]]
    logo_png: str | None = None
    mark: str = ""
    """The sender's name, printed large when there is no logo."""
    embedded_typeface: bool = False
    title: str = "Invoice"
    name: str = "Invoice"
    """The title with the number, as PDF readers show it."""


@cache
def load_face(name: str, file: Path, digest: str) -> frozenset[int]:
    """Register one bundled font and return the characters it can draw. Call with FONT_LOCK held."""
    try:
        data = file.read_bytes()
    except OSError as exc:
        raise PdfUnavailable("PDF font is unavailable") from exc
    if sha256(data).hexdigest() != digest:
        raise PdfUnavailable("PDF font integrity check failed")
    font = TTFont(name, BytesIO(data), validate=1, shapable=False)
    pdfmetrics.registerFont(font)
    return frozenset(code for code, glyph in font.face.charToGlyph.items() if glyph)


def load_glyphs() -> frozenset[int]:
    return load_face(EMBEDDED_FONT, FONT_FILE, FONT_SHA256)


def text_markup(text: str, glyphs: frozenset[int] | None) -> str:
    if glyphs is not None:
        text = normalize("NFC", text)
        if any(ord(char) not in glyphs or bidirectional(char) in {"R", "AL", "AN"}
               or category(char) in {"Cc", "Cf", "Cs", "Mc", "Me", "Mn"} for char in text if char not in "\r\n\t"):
            raise UnsupportedPdf("Use browser print for text outside the PDF font coverage")
    # User values never become ReportLab markup or URL/file references.
    return escape(text).replace("\r\n", "\n").replace("\r", "\n").replace("\n", "<br/>")


def render_document(document: PdfDocument, *, repeatable: bool = False) -> bytes:
    """`repeatable` leaves out the creation time, so the same document always gives the same bytes."""
    if not document.embedded_typeface:
        return _render_document(document, None, repeatable)
    # ReportLab documents the use of a registered TrueType font as non-concurrent.
    if not FONT_LOCK.acquire(timeout=2):
        raise PdfUnavailable("PDF renderer is busy")
    try:
        return _render_document(document, load_glyphs(), repeatable)
    finally:
        FONT_LOCK.release()


def _render_document(document: PdfDocument, glyphs: frozenset[int] | None, repeatable: bool) -> bytes:
    output = BytesIO()
    doc = SimpleDocTemplate(
        output, pagesize=A4 if document.orientation == "portrait" else landscape(A4),
        leftMargin=42, rightMargin=42, topMargin=42, bottomMargin=42,
        title=document.name, author=document.mark, invariant=int(repeatable),
    )
    accent = colors.HexColor(document.accent)
    pale = colors.HexColor("#F0F3F7")
    font = EMBEDDED_FONT if glyphs is not None else "Helvetica"
    strong = EMBEDDED_FONT if glyphs is not None else "Helvetica-Bold"
    base = ParagraphStyle("body", fontName=font, fontSize=10, leading=15,
                          textColor=colors.HexColor("#182333"), splitLongWords=True)
    heading_font = ("Times-Roman" if glyphs is None and
                    document.layout in ("editorial", "luxury") else font)
    heading = ParagraphStyle("heading", parent=base, fontName=heading_font,
                             fontSize=29, leading=35, textColor=accent)
    small = ParagraphStyle("small", parent=base, fontSize=9)
    section_heading = ParagraphStyle("section", parent=small, keepWithNext=True)
    accent_ink = colors.black if sum((accent.red, accent.green, accent.blue)) > 2 else colors.white
    label = ParagraphStyle("label", parent=base, fontName=strong, textColor=accent_ink)
    number = ParagraphStyle("number", parent=base, alignment=2, fontSize=9)
    # Twice the size of an item's amount, as on the Premium designs.
    grand = ParagraphStyle("grand", parent=label, alignment=2, fontSize=18, leading=23)
    width = doc.width

    def paragraph(text: str, style: ParagraphStyle = base) -> Paragraph:
        return Paragraph(text_markup(text, glyphs), style)

    def table(rows: Sequence[Sequence[Paragraph]], widths: Sequence[float],
              commands: list[tuple], repeat: int = 0) -> Table:  # type: ignore[type-arg]
        result = Table(rows, colWidths=widths, repeatRows=repeat, hAlign="LEFT", splitInRow=1)
        result.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"),
                                    ("TOPPADDING", (0, 0), (-1, -1), 9),
                                    ("BOTTOMPADDING", (0, 0), (-1, -1), 9)] + commands))
        return result

    def numeric_paragraph(value: str, cell_width: float, style: ParagraphStyle = number) -> Paragraph:
        if glyphs is None:
            return paragraph(value, style)
        measured = pdfmetrics.stringWidth(value, font, style.fontSize)
        available = cell_width - 13
        if measured <= available:
            return paragraph(value, style)
        size = style.fontSize * available / measured
        if size < 6:
            raise UnsupportedPdf("Use browser print to show these amounts at a readable size")
        fitted = ParagraphStyle("fitted-number", parent=style, fontSize=size)
        return paragraph(value, fitted)

    story = []
    if document.layout in ("luxury", "geometric", "sidebar"):
        story.extend([table([[""]], [width], [("BACKGROUND", (0, 0), (-1, -1), accent)]), Spacer(1, 18)])
    if document.logo_png:
        logo = Image(BytesIO(b64decode(document.logo_png[len(PNG_PREFIX):], validate=True)),
                     width=84, height=44, kind="bound", hAlign="LEFT")
        story.extend([logo, Spacer(1, 12)])
    elif document.mark:
        story.extend([paragraph(document.mark, ParagraphStyle("mark", parent=heading, fontName=strong, fontSize=18, leading=22)),
                      Spacer(1, 12)])
    story.extend([paragraph(document.title, heading), Spacer(1, 18)])
    parties = [[paragraph("FROM", small), paragraph("BILL TO", small)],
               [paragraph(document.seller), paragraph(document.customer)]]
    parties.extend([paragraph(left), paragraph(right)] for left, right in document.details)
    story.extend([table(parties, [width / 2, width / 2],
                        [("BACKGROUND", (0, 0), (-1, -1), pale)]), Spacer(1, 20)])
    rows = [[paragraph(column, label) for column in document.columns]]
    column_widths = [width * ratio for ratio in document.widths]
    rows.extend([
        paragraph(values[0]),
        *(numeric_paragraph(value, cell_width) for value, cell_width in
          zip(values[1:], column_widths[1:], strict=True)),
    ] for values in document.rows)
    story.extend([table(rows, column_widths,
                        [("BACKGROUND", (0, 0), (-1, 0), accent),
                         ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, pale])], 1),
                  Spacer(1, 20)])
    totals = [[paragraph(key), paragraph(value, number)] for key, value in document.totals[:-1]]
    last_label, total = document.totals[-1]
    totals.append([paragraph(last_label, label), numeric_paragraph(total, width / 2, grand)])
    story.append(KeepTogether([table(totals, [width / 2, width / 2],
                                     [("BACKGROUND", (0, -1), (-1, -1), accent), ("VALIGN", (0, -1), (-1, -1), "MIDDLE")])]))
    for title, text in document.sections:
        story.extend([Spacer(1, 15), paragraph(title, section_heading), paragraph(text)])
    def footer(canvas: Canvas, _: SimpleDocTemplate) -> None:
        check_length(canvas)
        canvas.saveState()
        canvas.setFont("Helvetica", 8)
        canvas.setFillColor(colors.HexColor("#182333"))
        canvas.drawString(42, 26, f"Page {canvas.getPageNumber()}")
        canvas.restoreState()

    try:
        doc.build(story, onFirstPage=footer, onLaterPages=footer)
    except LayoutError:
        raise UnsupportedPdf("Use browser print for this invoice layout") from None
    if output.tell() > MAX_PDF_BYTES:
        raise UnsupportedPdf("Use browser print for this invoice size")
    return output.getvalue()
