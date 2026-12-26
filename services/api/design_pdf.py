"""Print a premium design as a PDF: the same page the browser draws from a TemplateSpec.

Sizes follow premium.css, where 100 units are one page width. Every design keeps the same places for
the logo, names, amounts and QR code; design_art.py draws what changes. Every word comes from the
validated draft. Long drafts continue on pages that keep the paper, background and footer.
"""
from __future__ import annotations

from base64 import b64decode
from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from io import BytesIO
from typing import NamedTuple

import segno
from reportlab.lib.colors import HexColor  # type: ignore[import-untyped]
from reportlab.lib.pagesizes import A4  # type: ignore[import-untyped]
from reportlab.lib.styles import ParagraphStyle  # type: ignore[import-untyped]
from reportlab.lib.utils import ImageReader  # type: ignore[import-untyped]
from reportlab.pdfbase.pdfmetrics import stringWidth  # type: ignore[import-untyped]
from reportlab.pdfgen.canvas import Canvas  # type: ignore[import-untyped]
from reportlab.platypus import (  # type: ignore[import-untyped]
    BaseDocTemplate,
    Flowable,
    Frame,
    KeepTogether,
    NextPageTemplate,
    PageTemplate,
    Paragraph,
    Spacer,
    Table,
    TableStyle,
)
from reportlab.platypus.doctemplate import LayoutError  # type: ignore[import-untyped]

from .design_art import ARTWORK, HEIGHT, MM, WIDTH, Art, U, on_colour, read_logo, tint
from .design_backgrounds import WEBP_PREFIX
from .designs import Palette, TemplateSpec, _mix, backdrop_strength, heading_ink, rule_ink
from .draft_snapshots import DraftContent, DraftParty
from .invoice_words import name_of, title_lines, title_of
from .invoicing import InvoiceLineInput, InvoiceTotals, compute_totals
from .payment_methods import PaymentMethod, ScanTarget, methods_text, scan_target
from .pdf_document import (
    EMBEDDED_FONT,
    FONT_FILE,
    FONT_LOCK,
    MAX_PDF_BYTES,
    PdfUnavailable,
    UnsupportedPdf,
    check_length,
    load_face,
    load_glyphs,
    text_markup,
)

SIDE, FOOT = 6.6 * U, 11.4 * U
HEAD = ARTWORK.header * MM
# The total prints at exactly twice the size of an item's amount (owner direction).
AMOUNT, TOTAL = 1.5, 3.0
SUM_WIDTH, SUM_GAP, EDGE = 43 * U, 3 * U, 2 * U  # amounts and the total end on one line, EDGE inside the margin
QR, QR_GAP = 13 * U, 2 * U
STACKED_QR, STACK_GAP = 11 * U, 1.8 * U  # two or three codes, one under the other (owner direction)
NUMBER_WIDTH = 28 * U  # keeps a long invoice number inside the coloured corner
MIN_READABLE = 6.0
SHORT_TERMS = 40
SHORT_PAYMENT_LINES, SHORT_PAYMENT_CHARACTERS = 6, 240

FACES = {
    "VayadCapitals-SemiBold": "bfa793a8e55432350dc56733c15665f12d37bb0d473169100a26c3707bf0e8e2",
    "VayadDisplay-Bold": "49b6099ccd17047f9ae76428a9c9095af00aa139bf447cdd6a248ceb6afa0c75",
    "VayadText-Regular": "fdddde5ede7235d2c7797361fa9bd701c0cd2ae96bab6ea527aee9b86d798ed2",
    "VayadText-Bold": "3c0421076b9047a6c684642172ec777d191dbf7ecd38c099f379ff6f69b9fafc",
}
TEXT, STRONG = "VayadText-Regular", "VayadText-Bold"
DISPLAY = {"cinzel": "VayadCapitals-SemiBold", "playfair": "VayadDisplay-Bold", "nunito": STRONG}
CLOSING = {"business": "Thank you for your business", "trust": "Thank you for your trust",
           "partnership": "Thank you for your partnership", "choosing": "Thank you for choosing us"}


class Run(NamedTuple):
    """One line of text with the font that can draw all of it."""
    text: str
    font: str
    size: float
    space: float

    @property
    def width(self) -> float:
        return float(stringWidth(self.text, self.font, self.size)) + self.space * max(0, len(self.text) - 1)

    def draw(self, canvas: Canvas, x: float, y: float) -> None:
        canvas.saveState()  # letter spacing would otherwise leak into later text
        line = canvas.beginText(x, y)
        line.setFont(self.font, self.size)
        line.setCharSpace(self.space)
        line.textOut(self.text)
        canvas.drawText(line)
        canvas.restoreState()


@dataclass(frozen=True)
class Type:
    """Font choice. Noto Sans covers names and notes that the design's own fonts cannot draw."""
    glyphs: dict[str, frozenset[int]]
    fallback: frozenset[int]

    def font(self, text: str, preferred: str) -> str:
        return preferred if all(ord(c) in self.glyphs[preferred] for c in text if c not in "\r\n\t") else EMBEDDED_FONT

    def markup(self, text: str, preferred: str) -> tuple[str, str]:
        font = self.font(text, preferred)
        return text_markup(text, self.fallback if font == EMBEDDED_FONT else self.glyphs[font]), font

    def run(self, text: str, preferred: str, size: float, tracking: float = 0) -> Run:
        self.markup(text, preferred)  # refuses text that no bundled font can draw
        line = " ".join(text.split())
        return Run(line, self.font(line, preferred), size, tracking * size)


# ---- Text blocks -----------------------------------------------------------------------------------

class Line(Flowable):  # type: ignore[misc]
    """One tracked line, such as a label. `align` is 0 for left, 1 for centre and 2 for right."""
    def __init__(self, run: Run, colour: str, align: int = 0, leading: float = 1.4) -> None:
        super().__init__()
        self.run, self.colour, self.align, self.leading = run, colour, align, leading

    def wrap(self, width: float, _: float) -> tuple[float, float]:
        self.width, self.height = width, self.run.size * self.leading
        return self.width, self.height

    def draw(self) -> None:
        self.canv.setFillColor(HexColor(self.colour))
        self.run.draw(self.canv, (self.width - self.run.width) * self.align / 2, (self.height - self.run.size * .7) / 2)


class QrCode(Flowable):  # type: ignore[misc]
    """A code `side` points wide, with an optional caption under it."""
    def __init__(self, code: str, side: float, pictured: bool, caption: Run | None = None, ink: str = "#000000") -> None:
        super().__init__()
        self.code, self.side, self.caption, self.ink, self.pictured = code, side, caption, ink, pictured
        self.width, self.height = side, side + (.5 * U + caption.size * 1.3 if caption else 0)

    def wrap(self, *_: float) -> tuple[float, float]:
        return self.width, self.height

    def draw(self) -> None:
        canvas, rows = self.canv, segno.make_qr(self.code, error="m").matrix
        side, cell, top = self.side, self.side / len(rows), self.height
        canvas.saveState()
        if self.pictured:  # scanners need a light edge; a background picture may not be one
            canvas.setFillColor(HexColor("#FFFFFF"))
            canvas.rect(-3 * cell, top - side - 3 * cell, side + 6 * cell, side + 6 * cell, stroke=0, fill=1)
        canvas.setFillColor(HexColor("#000000"))
        path = canvas.beginPath()  # one path, so no hairlines show between the squares
        for y, row in enumerate(rows):
            for x, dark in enumerate(row):
                if dark:
                    path.rect(x * cell, top - (y + 1) * cell, cell, cell)
        canvas.drawPath(path, stroke=0, fill=1)
        if self.caption:
            canvas.setFillColor(HexColor(self.ink))
            self.caption.draw(canvas, (side - self.caption.width) / 2, self.caption.size * .3)
        canvas.restoreState()


class Grand(Flowable):  # type: ignore[misc]
    """The total, in the design's bar, ribbon or box. A long one goes under its label."""
    def __init__(self, label: Run, amount: Run, style: str, palette: Palette) -> None:
        super().__init__()
        self.label, self.amount, self.style, self.palette = label, amount, style, palette
        self.left = (3.4 if style == "ribbon" else 2) * U

    def wrap(self, width: float, _: float) -> tuple[float, float]:
        room = width - self.left - EDGE
        if self.amount.width > room:
            size = self.amount.size * room / self.amount.width
            if size < MIN_READABLE:
                raise UnsupportedPdf("Use browser print to show these amounts at a readable size")
            self.amount = self.amount._replace(size=size)
        self.stacked = self.label.width + 2 * U + self.amount.width > room
        self.width, self.height = width, 2.6 * U + TOTAL * U * 1.3 + (self.label.size * 1.25 if self.stacked else 0)
        return self.width, self.height

    def draw(self) -> None:
        canvas, w, h, p = self.canv, self.width, self.height, self.palette
        canvas.saveState()
        if self.style == "ribbon":
            canvas.setFillColor(HexColor(p.metal))
            band = canvas.beginPath()
            band.moveTo(0, 0)
            for x, y in ((w, 0), (w, h), (0, h), (1.6 * U, h / 2)):
                band.lineTo(x, y)
            band.close()
            canvas.drawPath(band, stroke=0, fill=1)
            ink = on_colour(p.metal, p)
        elif self.style == "bar":
            canvas.setFillColor(HexColor(p.primary))
            canvas.roundRect(0, 0, w, h, .8 * U, stroke=0, fill=1)
            ink = on_colour(p.primary, p)
        else:
            canvas.setStrokeColor(HexColor(rule_ink(p)))
            canvas.setLineWidth(.3 * U)
            canvas.setFillColor(HexColor(p.paper))  # nothing runs under the amount
            canvas.rect(.15 * U, .15 * U, w - .3 * U, h - .3 * U, stroke=1, fill=1)
            ink = heading_ink(p)
        canvas.restoreState()
        canvas.setFillColor(HexColor(ink))
        line = TOTAL * U * 1.3
        self.label.draw(canvas, self.left, h - 1.3 * U - self.label.size if self.stacked else (h - self.label.size * .7) / 2)
        self.amount.draw(canvas, w - EDGE - self.amount.width, 1.3 * U + (line - self.amount.size * .7) / 2)


class PinBottom(Flowable):  # type: ignore[misc]
    """Sits at the foot of the page when it fits there, and flows as ordinary text when it does not."""
    def __init__(self, block: Flowable, flowing: list[Flowable]) -> None:
        super().__init__()
        self.block, self.flowing = block, flowing

    def wrap(self, width: float, height: float) -> tuple[float, float]:
        _, self.needed = self.block.wrapOn(self.canv, width, height)
        self.width, self.height = width, max(self.needed, height - 1)
        return self.width, self.height

    def split(self, _width: float, _height: float) -> list[Flowable]:
        return self.flowing

    def draw(self) -> None:
        self.block.drawOn(self.canv, 0, 0)


# ---- Page ------------------------------------------------------------------------------------------

def _day(value: date | None) -> str:
    return "—" if value is None else f"{value:%b} {value.day}, {value.year}"


def _terms_note(terms: str) -> str:
    if not terms:
        return "Thank you."
    if terms.lower().startswith("net "):
        return f"Payment is due {terms.lower()} from the invoice date."
    return f"Payment is {terms.lower()}."


def _amount(value: str, digits: int) -> str:
    whole = Decimal(value)
    exponent = whole.as_tuple().exponent
    return f"{whole:,.{max(digits, -exponent if isinstance(exponent, int) else 0)}f}"


def _contact(party: DraftParty | None) -> list[str]:
    if party is None:
        return []
    return [text for text in (party.address, party.email, party.phone, party.website,
                              "Tax ID " + party.tax_id if party.tax_id else "") if text]


def _details(line: InvoiceLineInput, digits: int) -> str:
    """The unit, discount and tax of one line. `lineDetail` in DesignedPaper.tsx prints the same words."""
    parts = [f"per {line.unit}" if line.unit else ""]
    if line.discount_amount is not None:
        parts.append("Fixed discount " + _amount(line.discount_amount, digits))
    elif Decimal(line.discount_percent):
        parts.append(f"{line.discount_percent}% discount")
    if Decimal(line.tax_percent) or line.tax_inclusive:
        parts.append(f"{line.tax_percent}% tax " + ("included" if line.tax_inclusive else "added"))
    return ", ".join(filter(None, parts))


def name_size(name: str, wordmark: bool) -> float:
    """The first size to try, in page-width units. Same steps as `nameSize` in PremiumInvoice.tsx."""
    steps = ((14, 4.6), (28, 3.8), (48, 3.0)) if wordmark else ((14, 3.2), (28, 2.7), (48, 2.2))
    size = next((size for limit, size in steps if len(name) <= limit), 2.4 if wordmark else 1.9)
    longest = max((len(word) for word in name.split()), default=1)
    return min(size, (47 if wordmark else 30) / (longest * .86))


type Cell = Flowable | list[Flowable] | str


class DesignPage:
    def __init__(self, draft: DraftContent, spec: TemplateSpec, type_: Type) -> None:
        self.draft, self.spec, self.type = draft, spec, type_
        self.palette = spec.palette
        self.heading_ink = heading_ink(spec.palette)
        self.display = DISPLAY[spec.typography.display]
        self.inner = WIDTH - 2 * SIDE
        presentation = draft.presentation
        assert presentation is not None
        self.presentation = presentation
        self.mark = read_logo(presentation.logo_png) if presentation.logo_png else None
        self.seller = (draft.sender.name if draft.sender else "") or presentation.sender_label or "Your business"
        self.backdrop = backdrop_strength(spec)
        self.pictured = presentation.background is not None and self.backdrop > 0
        self.methods = draft.payment_methods or []
        payment = (draft.payment_instructions or "").strip()
        # The saved instructions repeat the payment methods as text; only different words are printed as well.
        self.payment = "" if self.methods and payment == methods_text(self.methods) else payment
        self.beside = not self.methods and payment.count("\n") < SHORT_PAYMENT_LINES and len(payment) <= SHORT_PAYMENT_CHARACTERS

    # -- helpers

    def text(self, value: str, size: float = 1.38, font: str = TEXT, *, align: int = 0, colour: str | None = None) -> Paragraph:
        markup, face = self.type.markup(value, font)
        style = ParagraphStyle("t", fontName=face, fontSize=size * U, leading=size * U * 1.4, alignment=align,
                               textColor=HexColor(colour or self.palette.ink), splitLongWords=True)
        return Paragraph(markup, style)

    def number(self, value: str, room: float) -> Paragraph:
        natural = stringWidth(value, self.type.font(value, TEXT), AMOUNT * U)
        fitted = min(AMOUNT, AMOUNT * room / natural) if natural else AMOUNT
        if fitted * U < MIN_READABLE:
            raise UnsupportedPdf("Use browser print to show these amounts at a readable size")
        return self.text(value, fitted, align=2)

    def label(self, text: str, tracking: float = .08, colour: str | None = None, align: int = 0) -> Line:
        shown = text.upper() if self.spec.typography.labels == "upper" else text
        return Line(self.type.run(shown, STRONG, 1.2 * U, tracking), colour or self.heading_ink, align)

    def table(self, rows: list[list[Cell]], widths: list[float], commands: list[tuple],  # type: ignore[type-arg]
              repeat: int = 0) -> Table:
        table = Table(rows, colWidths=widths, repeatRows=repeat, hAlign="LEFT", splitInRow=1)
        table.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), *((side, (0, 0), (-1, -1), 0) for side in (
            "LEFTPADDING", "RIGHTPADDING", "TOPPADDING", "BOTTOMPADDING")), *commands]))
        return table

    def fields(self, entries: list[tuple[str, str]], width: float, edge: float = 0) -> Table:
        """Names on the left, bold values ending on the right."""
        names = max(stringWidth(name, TEXT, 1.38 * U) for name, _ in entries) + 1.6 * U
        rows: list[list[Cell]] = [[self.text(name), self.text(value, AMOUNT, STRONG, align=2)] for name, value in entries]
        return self.table(rows, [edge + names, width - edge - names], [
            ("LEFTPADDING", (0, 0), (0, -1), edge), ("RIGHTPADDING", (1, 0), (1, -1), edge), ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("TOPPADDING", (0, 0), (-1, -1), .35 * U), ("BOTTOMPADDING", (0, 0), (-1, -1), .35 * U)])

    # -- canvas layers

    def paper(self, canvas: Canvas) -> Art:
        p = self.palette
        canvas.setFillColor(HexColor(p.paper))
        canvas.rect(0, 0, WIDTH, HEIGHT, stroke=0, fill=1)
        if self.presentation.background and self.pictured:
            picture = ImageReader(BytesIO(b64decode(self.presentation.background[len(WEBP_PREFIX):], validate=True)))
            canvas.saveState()
            if self.backdrop < 1:
                canvas.setFillAlpha(self.backdrop)
            canvas.drawImage(picture, 0, 0, WIDTH, HEIGHT)
            canvas.restoreState()
        art = Art(canvas, self.spec, self.mark)
        art.page(plain=self.pictured)
        closing = self.type.run(CLOSING[self.spec.closing], self.display, 1.5 * U, .06)
        canvas.setFillColor(HexColor(self.heading_ink if self.spec.footer == "line" else on_colour(p.primary, p)))
        closing.draw(canvas, (WIDTH - closing.width) / 2, 2.7 * U)
        return art

    def first(self, canvas: Canvas, _: BaseDocTemplate) -> None:
        canvas.saveState()
        art = self.paper(canvas)
        art.header()
        art.logo()
        self.brand(canvas, art.name_ink)
        self.title(canvas, art.title_ink)
        canvas.restoreState()

    def later(self, canvas: Canvas, doc: BaseDocTemplate) -> None:
        check_length(canvas)
        canvas.saveState()
        self.paper(canvas)
        canvas.setFillColor(HexColor(self.heading_ink))
        self.type.run(f"{name_of(self.draft)}, {self.seller}"[:90], STRONG, 1.2 * U).draw(canvas, SIDE, HEIGHT - 10 * MM)
        page = self.type.run(f"Page {doc.page}", STRONG, 1.2 * U)
        page.draw(canvas, WIDTH - SIDE - page.width, HEIGHT - 10 * MM)
        canvas.setStrokeColor(HexColor(rule_ink(self.palette)))
        canvas.setLineWidth(.3 * U)
        canvas.line(SIDE, HEIGHT - 12.4 * MM, WIDTH - SIDE, HEIGHT - 12.4 * MM)
        canvas.restoreState()

    def name_lines(self, room: float) -> list[Run]:
        """The whole business name, smaller when it is long. Without a logo it is the mark, so it starts larger."""
        words, tracking = self.seller.upper().split(), .08 if self.spec.typography.tracking == "wide" else .02
        size, tallest = name_size(self.seller, self.mark is None), 12 * U

        def lines(width: float) -> list[Run]:
            found: list[str] = []
            for word in words:
                joined = f"{found[-1]} {word}" if found else word
                if found and self.type.run(joined, self.display, size * U, tracking).width <= width:
                    found[-1] = joined
                else:
                    found.append(word)
            return [self.type.run(line, self.display, size * U, tracking) for line in found]

        while size * U >= MIN_READABLE:
            runs = lines(room)
            if len(runs) * size * U * 1.12 <= tallest and all(run.width <= room for run in runs):
                # Even lines, as `text-wrap: balance` gives in the browser.
                for share in range(95, 40, -5):
                    even = lines(room * share / 100)
                    if len(even) > len(runs) or any(run.width > room for run in even):
                        break
                    runs = even
                return runs
            size *= .92
        raise UnsupportedPdf("Use browser print for this business name")

    def brand(self, canvas: Canvas, ink: str) -> None:
        left, room = (SIDE + 17 * U, 33.8 * U) if self.mark else (SIDE, 50.8 * U)
        names = self.name_lines(room)
        tagline = self.text(self.presentation.tagline, 1.35, STRONG, colour=ink) if self.presentation.tagline else None
        tagline_height = tagline.wrap(room, HEAD)[1] if tagline else 0
        y = HEIGHT - HEAD / 2 + (sum(run.size * 1.12 for run in names) + (tagline_height + .9 * U if tagline else 0)) / 2
        canvas.setFillColor(HexColor(ink))
        for run in names:
            y -= run.size * 1.12
            run.draw(canvas, left, y + run.size * .26)
        if tagline:
            tagline.drawOn(canvas, left, y - .9 * U - tagline_height)

    def title(self, canvas: Canvas, ink: str) -> None:
        number, size = self.draft.draft_number, 1.8 * U
        rows: list[Run] = []
        while number:
            fit = next((n for n in range(len(number), 0, -1) if self.type.run(number[:n], STRONG, size).width <= NUMBER_WIDTH), 1)
            rows.append(self.type.run(number[:fit], STRONG, size))
            number = number[fit:]
        titles, title_size = title_lines(title_of(self.draft))
        named = [self.type.run(line.upper(), self.display, title_size * U, .04) for line in titles]
        shrink = min(1, NUMBER_WIDTH / max(run.width for run in named))
        lines = [*((run._replace(size=run.size * shrink, space=run.space * shrink), 1.05, 0.0) for run in named),
                 *((row, 1.4, .5 * U if i == 0 else 0.0) for i, row in enumerate(rows))]
        y = HEIGHT - HEAD / 2 + sum(run.size * leading + above for run, leading, above in lines) / 2
        canvas.setFillColor(HexColor(ink))
        for run, leading, above in lines:
            y -= run.size * leading + above
            run.draw(canvas, WIDTH - SIDE - run.width, y + run.size * (leading - .7) / 2)

    # -- content

    def facts(self) -> Table:
        draft, invoice = self.draft, self.draft.invoice
        entries = [("Invoice date", _day(invoice.issue_date)), ("Due date", _day(invoice.due_date))]
        if invoice.terms and len(invoice.terms) <= SHORT_TERMS:
            entries.append(("Terms", invoice.terms))
        if draft.reference:
            entries.append(("Reference", draft.reference))

        def party(name: str, who: str, lines: list[str]) -> list[Flowable]:
            return [self.label(name), Spacer(1, .5 * U), self.text(who, 1.9, self.display), Spacer(1, .3 * U), *(self.text(line) for line in lines)]
        gap, when = 2.8 * U, 29 * U
        half = (self.inner - 2 * gap - when) / 2
        customer = draft.customer
        rule = [("LINEABOVE", (column, 0), (column, 0), .3 * U, HexColor(rule_ink(self.palette))) for column in (0, 2, 4)]
        return self.table([[party("From", self.seller, _contact(draft.sender)), "",
                            party("Bill to", (customer.name if customer else "") or draft.client_name, _contact(customer)), "",
                            [self.label("Details"), Spacer(1, .5 * U), self.fields(entries, when)]]],
                          [half, gap, half, gap, when], [*rule, ("TOPPADDING", (0, 0), (-1, -1), 1.15 * U)])

    def items(self, totals: list[str], digits: int) -> Table:
        p, spec, invoice = self.palette, self.spec, self.draft.invoice
        solid = spec.table in ("solid", "metal")
        head_ink = on_colour(p.primary, p) if solid else self.heading_ink
        widths = [self.inner * share for share in (.06, .45, .10, .19, .20)]
        pad = 1.1 * U
        room = [width - 2 * pad for width in widths[:4]] + [widths[4] - pad - EDGE]
        titles = ("No.", "Description", "Qty", "Unit price", f"Amount ({invoice.currency})")
        rows: list[list[Cell]] = [[self.label(name, .06, head_ink, align) for name, align in zip(titles, (1, 0, 2, 2, 2), strict=True)]]
        soft = _mix(p.ink, p.paper, .2)
        for i, (line, total) in enumerate(zip(invoice.items, totals, strict=True), 1):
            words: list[Flowable] = [self.text(line.description, AMOUNT, STRONG)]
            if detail := _details(line, digits):
                words.append(self.text(detail, 1.2, colour=soft))
            rows.append([self.text(str(i), AMOUNT, align=1), words, self.number(line.quantity, room[2]),
                         self.number(_amount(line.unit_price, digits), room[3]), self.number(_amount(total, digits), room[4])])
        first, last = (0, 0), (-1, 0)
        commands: list[tuple] = [("LINEBELOW", (0, 1), (-1, -1), .12 * U, tint(p.ink, .16)),  # type: ignore[type-arg]
                                 ("LEFTPADDING", (0, 0), (-1, -1), pad), ("RIGHTPADDING", (0, 0), (-1, -1), pad),
                                 ("LEFTPADDING", (0, 0), (0, -1), 0), ("RIGHTPADDING", (0, 0), (0, -1), 0), ("RIGHTPADDING", (4, 0), (4, -1), EDGE),
                                 ("TOPPADDING", (0, 0), (-1, -1), 1.15 * U), ("BOTTOMPADDING", (0, 0), (-1, -1), 1.15 * U),
                                 # A paragraph starts at the top of its line; a browser centres it.
                                 ("TOPPADDING", (0, 1), (-1, -1), 1.35 * U), ("BOTTOMPADDING", (0, 1), (-1, -1), .95 * U)]
        if solid:
            commands.append(("BACKGROUND", first, last, HexColor(p.primary)))
            commands += [("BACKGROUND", (0, row), (-1, row), tint(p.metal_light, .16)) for row in range(2, len(rows), 2)]
        if spec.table == "metal":
            commands.append(("LINEBELOW", first, last, .4 * U, HexColor(p.metal)))
        elif spec.table == "outline":
            commands += [(edge, first, last, .3 * U, HexColor(rule_ink(p))) for edge in ("LINEABOVE", "LINEBELOW")]
        elif spec.table == "minimal":
            commands.append(("LINEBELOW", first, last, .2 * U, HexColor(p.ink)))
        return self.table(rows, widths, commands, repeat=1)

    def pay(self, width: float) -> Cell:
        """QR codes in one column with their details beside them, left of the total on every design."""
        stacked = len(self.methods) > 1 and any(method.code for method in self.methods)
        side = STACKED_QR if stacked else QR
        rows: list[tuple[Cell, list[Flowable]]] = []
        if stacked:
            rows = [(QrCode(m.code, side, self.pictured) if m.code else "", self.method(m)) for m in self.methods]
        elif self.methods:
            code = self.methods[0].code
            rows = [(self.scan(ScanTarget(code, "Scan to pay")) if code else "", [part for m in self.methods for part in self.method(m)])]
        else:
            found = scan_target(self.payment, self.draft.sender.website if self.draft.sender else "")
            words: list[Flowable] = [Spacer(1, .4 * U), self.text(self.payment)] if self.payment and self.beside else []
            rows = [(self.scan(found) if found else "", words)]
        if rows[0][1]:
            rows[0][1].insert(0, self.label("Payment details"))
        if all(code == "" for code, _ in rows):
            return rows[0][1] or ""
        return self.table([[code, "", words or ""] for code, words in rows], [side, QR_GAP, width - side - QR_GAP],
                          [("TOPPADDING", (0, 1), (-1, -1), STACK_GAP)] if len(rows) > 1 else [])

    def scan(self, target: ScanTarget) -> QrCode:
        return QrCode(target.code, QR, self.pictured, self.type.run(target.label, STRONG, 1.2 * U), self.palette.ink)

    def method(self, method: PaymentMethod) -> list[Flowable]:
        return [Spacer(1, .5 * U), self.text(method.name, 1.5, STRONG), *([self.text(method.details)] if method.details else [])]

    def total(self, totals: InvoiceTotals, digits: int) -> Table:
        currency, inclusive = self.draft.invoice.currency, any(line.tax_inclusive for line in self.draft.invoice.items)
        entries = [("Quoted subtotal" if inclusive else "Subtotal", totals.subtotal)]
        if Decimal(totals.discount_total):
            entries.append(("Discount", totals.discount_total))
        if inclusive:
            entries.append(("Subtotal before tax", totals.taxable_total))
        if Decimal(totals.tax_total):
            entries.append(("Tax (included where marked)" if inclusive else "Tax", totals.tax_total))
        grand = Grand(self.type.run("Total due", STRONG, 1.4 * U),
                      self.type.run(f"{currency} {_amount(totals.total, digits)}", STRONG, TOTAL * U), self.spec.totals, self.palette)
        side = self.inner - SUM_WIDTH - SUM_GAP
        return self.table([[self.pay(side), "", [self.fields([(name, f"{currency} {_amount(value, digits)}") for name, value in entries], SUM_WIDTH, EDGE),
                                                 Spacer(1, 1 * U), grand]]], [side, SUM_GAP, SUM_WIDTH], [])

    def notes(self) -> PinBottom:
        invoice = self.draft.invoice
        written = [*(f"{name}: {value}" for name, value in (self.draft.custom_fields or {}).items()), invoice.notes, self.draft.policies or "",
                   invoice.terms if len(invoice.terms) > SHORT_TERMS else _terms_note(invoice.terms)]
        blocks: list[Flowable] = []
        if self.payment and not self.beside:
            blocks += [self.label("Payment details"), Spacer(1, .4 * U), self.text(self.payment), Spacer(1, 1.6 * U)]
        blocks.append(self.label("Notes & terms"))
        for note in filter(None, written):
            blocks += [Spacer(1, .4 * U), self.text(note)]
        return PinBottom(self.table([[blocks]], [self.inner], []), blocks)

    def story(self) -> list[Flowable]:
        totals = compute_totals(self.draft.invoice)
        digits = len(totals.total.partition(".")[2])
        return [NextPageTemplate("later"), self.facts(), Spacer(1, 3.2 * U),
                self.items([line.total for line in totals.lines], digits), Spacer(1, 2.6 * U),
                KeepTogether([self.total(totals, digits)]), Spacer(1, 2 * U), self.notes()]


def _render(draft: DraftContent, spec: TemplateSpec, repeatable: bool) -> bytes:
    glyphs = {name: load_face(name, FONT_FILE.with_name(name + ".ttf"), digest) for name, digest in FACES.items()}
    page = DesignPage(draft, spec, Type(glyphs, load_glyphs()))
    output = BytesIO()
    def frame(above: float) -> Frame:
        return Frame(SIDE, FOOT, page.inner, HEIGHT - FOOT - above, leftPadding=0, rightPadding=0, topPadding=0, bottomPadding=0)
    doc = BaseDocTemplate(output, pagesize=A4, title=name_of(draft), author=page.seller, invariant=int(repeatable), pageTemplates=[
        PageTemplate("first", [frame(HEAD + 3.2 * U)], onPage=page.first), PageTemplate("later", [frame(17 * MM)], onPage=page.later)])
    try:
        doc.build(page.story())
    except LayoutError:
        raise UnsupportedPdf("Use browser print for this invoice layout") from None
    if output.tell() > MAX_PDF_BYTES:
        raise UnsupportedPdf("Use browser print for this invoice size")
    return output.getvalue()


def render_design(draft: DraftContent, spec: TemplateSpec, *, repeatable: bool = False) -> bytes:
    """`repeatable` leaves out the creation time, so the same draft always gives the same bytes."""
    # Registered fonts and their per-document subsets are not safe to use from two requests at once.
    if not FONT_LOCK.acquire(timeout=2):
        raise PdfUnavailable("PDF renderer is busy")
    try:
        return _render(draft, spec, repeatable)
    finally:
        FONT_LOCK.release()


