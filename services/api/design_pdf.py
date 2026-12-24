"""Print a premium design as a PDF: the same page the browser draws from a TemplateSpec.

Sizes follow premium.css, where 100 units are one page width. The artwork is drawn from the spec,
never from markup, and every word comes from the validated draft. Long drafts continue on pages
that keep the paper, background and footer but drop the brand header.
"""
from __future__ import annotations

from base64 import b64decode
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from io import BytesIO
from math import cos, radians, sin
from typing import NamedTuple

from reportlab.lib.colors import Color, HexColor  # type: ignore[import-untyped]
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

from .design_backgrounds import WEBP_PREFIX
from .designs import Palette, TemplateSpec, _luminance
from .draft_snapshots import PNG_PREFIX, DraftContent, DraftParty
from .invoicing import compute_totals
from .pdf_document import (
    EMBEDDED_FONT,
    FONT_FILE,
    FONT_LOCK,
    MAX_PDF_BYTES,
    PdfUnavailable,
    UnsupportedPdf,
    load_face,
    load_glyphs,
    text_markup,
)
from .svg_path import Point, parse_path

WIDTH, HEIGHT = A4
U = WIDTH / 100  # one page-width unit, as `cqi` in premium.css
MM = WIDTH / 210
SIDE = 6.6 * U
FOOT = 30 * MM
MIN_AMOUNT_SIZE = 6.0
WATERMARK = .12  # shapes behind the text stay a hint; same value in PremiumInvoice.tsx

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
HEADER_BAND = {"full": "M0 0H210V50H0Z", "angled": "M0 0H210V38L0 54Z", "arched": "M0 0H210V44Q105 62 0 44Z"}
# A centred brand reaches further right than the slope does, so its band stays under the whole line.
CENTRED_ANGLE = "M0 0H210V46L0 54Z"
RIBBON_ANGLE = "M0 0H210V34C124 67 60 44 0 55Z"  # ends beneath the gold ribbon
FOOTER_BAND = {"full": "M0 40H210V60H0Z", "angled": "M0 48L210 34V60H0Z",
               "wave": "M0 44C50 32 90 56 140 44S200 36 210 42V60H0Z"}
NOTICE = "Draft estimate, not a tax invoice, no payment obligation"

Place = Callable[[Point], Point]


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


def _contrast(a: str, b: str) -> float:
    low, high = sorted((_luminance(a), _luminance(b)))
    return (high + 0.05) / (low + 0.05)


def on_colour(band: str, palette: Palette) -> str:
    return palette.paper if _contrast(band, palette.paper) >= _contrast(band, palette.ink) else palette.ink


def _mix(colour: str, share: float) -> Color:
    base = HexColor(colour)
    return Color(base.red, base.green, base.blue, alpha=share)


# ---- Artwork ---------------------------------------------------------------------------------------

class Art:
    def __init__(self, canvas: Canvas, palette: Palette) -> None:
        self.canvas, self.palette = canvas, palette

    def colour(self, ink: str) -> str:
        return str(getattr(self.palette, ink))

    def path(self, d: str, place: Place, *, fill: str = "none", stroke: str = "none", width: float = 0, opacity: float = 1) -> None:
        canvas = self.canvas
        try:
            segments = parse_path(d)
        except (ValueError, ZeroDivisionError):
            raise UnsupportedPdf("Use browser print for this custom design") from None
        path, points = canvas.beginPath(), []
        for kind, raw in segments:
            spots = [place(p) for p in raw]
            points += spots
            if kind == "M":
                path.moveTo(*spots[0])
            elif kind == "L":
                path.lineTo(*spots[0])
            elif kind == "C":
                path.curveTo(*spots[0], *spots[1], *spots[2])
            else:
                path.close()
        canvas.saveState()
        canvas.setFillAlpha(opacity)
        canvas.setStrokeAlpha(opacity)
        if fill == "metal":
            canvas.saveState()
            canvas.clipPath(path, stroke=0, fill=0)
            xs, ys = [x for x, _ in points], [y for _, y in points]
            self.metal(min(xs), max(ys), max(xs), min(ys))
            canvas.restoreState()
        elif fill != "none":
            canvas.setFillColor(HexColor(self.colour(fill)))
            canvas.drawPath(path, stroke=0, fill=1)
        if stroke != "none" and width:
            canvas.setStrokeColor(HexColor(self.colour(stroke)))
            canvas.setLineWidth(width)
            canvas.drawPath(path, stroke=1, fill=0)
        canvas.restoreState()

    def metal(self, x0: float, y0: float, x1: float, y1: float) -> None:
        dark, light = HexColor(self.palette.metal), HexColor(self.palette.metal_light)
        self.canvas.linearGradient(x0, y0, x1, y1, (dark, light, dark, light), (0, .45, .7, 1), extend=True)

    def shapes(self, spec: TemplateSpec, zone: str, left: float, top: float, width: float, height: float) -> None:
        """Generated shapes live in a 0-100 box, are cut at its edge and keep their line width."""
        own = [s for s in spec.shapes if s.zone == zone]
        if not own:
            return
        self.canvas.saveState()
        edge = self.canvas.beginPath()
        edge.rect(left, top - height, width, height)
        self.canvas.clipPath(edge, stroke=0, fill=0)
        for s in own:
            self.path(s.d, lambda p: (left + p[0] * width / 100, top - p[1] * height / 100), fill=s.fill, stroke=s.stroke,
                      width=s.stroke_width * .75, opacity=s.opacity * (WATERMARK if zone == "watermark" else 1))
        self.canvas.restoreState()


def _leaf(x: float, y: float, turn: float, place: Place) -> Place:
    c, s = cos(radians(turn)), sin(radians(turn))
    return lambda p: place((x + c * p[0] - s * p[1], y + s * p[0] + c * p[1]))


LEAF = "M0 0Q5 -5 10 0Q5 4 0 0Z"


def _top(point: Point) -> Point:
    return point[0] * MM, HEIGHT - point[1] * MM


def _bottom(point: Point) -> Point:
    return point[0] * MM, (60 - point[1]) * MM


def draw_header(art: Art, spec: TemplateSpec, *, wordmark: bool = False) -> None:
    """A `wordmark` stands where the logo tile covered the ornament, so the centre piece shrinks to a crown above it."""
    centred, banded = spec.layout in ("crest", "frame"), spec.header != "none"
    if banded:
        slope = RIBBON_ANGLE if spec.ornament == "ribbon" else CENTRED_ANGLE
        art.path(slope if centred and spec.header == "angled" else HEADER_BAND[spec.header], _top, fill="primary")
    if spec.layout == "frame":
        art.path("M5 64V5H205V64", _top, stroke="metal", width=.8 * MM)
    match spec.ornament:
        case "ribbon":
            art.path("M0 0H96C70 18 38 30 0 36Z", _top, fill="secondary", opacity=.55)
            art.path("M0 52C58 40 122 64 210 30V37C124 70 60 48 0 58Z", _top, fill="metal")
            art.path("M124 0H210V22C186 13 152 6 124 0Z", _top, fill="metal", opacity=.9)
            art.path("M150 0H210V10C190 6 168 3 150 0Z", _top, fill="secondary", opacity=.7)
        case "deco":
            if centred:
                share = .4 if wordmark else 1
                for i in range(7):
                    art.path(f"M105 0L{105 + (i * 9 - 27) * share} {22 * share}", _top, stroke="metal", width=(.4 if wordmark else .6) * MM)
                art.path(f"M{105 - 19 * share} {22 * share}Q105 {34 * share} {105 + 19 * share} {22 * share}", _top,
                         stroke="metal", width=(.5 if wordmark else .9) * MM)
                art.path("M8 8H40M8 8V32M12 12H36M12 12V28", _top, stroke="metal", width=.6 * MM)
            else:
                art.path("M178 0L202 24M188 0L202 14", _top, stroke="metal", width=.4 * MM)
            art.path("M170 8H202M202 8V32M174 12H198M198 12V28", _top, stroke="metal", width=.6 * MM)
        case "botanical":
            for i in range(5):
                if centred:
                    art.path(LEAF, _leaf(8 + i * 6, 30 - i * 5, -35 + i * 9, _top), fill="metal")
                art.path(LEAF, _leaf(202 - i * 6, 30 - i * 5, 215 - i * 9, _top), fill="metal")
            if centred:
                art.path("M6 34C18 24 28 14 36 4", _top, stroke="metal", width=.5 * MM)
            art.path("M204 34C192 24 182 14 174 4", _top, stroke="metal", width=.5 * MM)
        case "geometric" if banded:
            art.path("M132 0H210V48Z", _top, fill="secondary", opacity=.75)
            art.path("M168 0H210V26Z", _top, fill="metal")
            art.path("M0 0H44L0 30Z", _top, fill="secondary", opacity=.5)
            art.path("M120 0L210 58", _top, stroke="metal", width=.5 * MM)
        case "geometric":
            art.path("M182 0H210V22Z", _top, fill="secondary", opacity=.85)
            art.path("M196 0H210V11Z", _top, fill="metal")
            art.path("M168 0L210 30", _top, stroke="metal", width=.45 * MM)
        case "wave":
            art.path("M0 40C40 54 80 28 120 40S190 52 210 36V0H0Z", _top, fill="secondary", opacity=.45)
            art.path("M0 47C44 60 86 34 128 46S192 56 210 44", _top, stroke="metal", width=1.2 * MM)
    art.shapes(spec, "header", 0, HEIGHT, WIDTH, 64 * MM)
    art.shapes(spec, "corner_tl", 0, HEIGHT, 60 * MM, 60 * MM)


def draw_footer(art: Art, spec: TemplateSpec) -> None:
    if spec.footer == "line":
        art.path("M14 46H196", _bottom, stroke="metal", width=.6 * MM)
    else:
        art.path(FOOTER_BAND[spec.footer], _bottom, fill="primary")
    match spec.ornament:
        case "ribbon":
            art.path("M0 36C70 50 140 22 210 38V42C140 27 70 54 0 40Z", _bottom, fill="metal")
        case "deco":
            art.path("M20 36H190M30 33H180", _bottom, stroke="metal", width=.5 * MM)
        case "botanical":
            for i in range(3):
                art.path(LEAF, _leaf(184 + i * 7, 42 - i, 200 + i * 12, _bottom), fill="metal")
        case "geometric":
            art.path("M0 60L0 30L48 60Z", _bottom, fill="secondary", opacity=.6)
        case "wave":
            art.path("M0 40C50 28 92 52 140 40S198 30 210 38", _bottom, stroke="metal", width=MM)
    art.shapes(spec, "footer", 0, 60 * MM, WIDTH, 60 * MM)
    art.shapes(spec, "corner_br", 150 * MM, 60 * MM, 60 * MM, 60 * MM)


# ---- Text blocks -----------------------------------------------------------------------------------

class Title(Flowable):  # type: ignore[misc]
    """A tracked line, and an optional tracked line under it."""
    def __init__(self, lines: list[tuple[Run, Color]], centred: bool) -> None:
        super().__init__()
        self.lines, self.centred = lines, centred

    def wrap(self, width: float, _: float) -> tuple[float, float]:
        self.width, self.height = width, sum(run.size * 1.2 for run, _ in self.lines)
        return self.width, self.height

    def draw(self) -> None:
        y = self.height
        for run, colour in self.lines:
            y -= run.size
            self.canv.setFillColor(colour)
            run.draw(self.canv, (self.width - run.width) / 2 if self.centred else 0, y + run.size * .1)
            y -= run.size * .2


class Tab(Flowable):  # type: ignore[misc]
    """Section label on a slanted band with a metal edge."""
    def __init__(self, run: Run, palette: Palette) -> None:
        super().__init__()
        self.run, self.palette = run, palette
        self.width, self.height = run.width + 5.6 * U, run.size * 1.4 + 1.5 * U

    def wrap(self, *_: float) -> tuple[float, float]:
        return self.width, self.height

    def draw(self) -> None:
        canvas, w, h = self.canv, self.width, self.height
        canvas.saveState()
        band = canvas.beginPath()
        band.moveTo(0, 0)
        band.lineTo(w - 1.8 * U, 0)
        band.lineTo(w, h)
        band.lineTo(0, h)
        band.close()
        canvas.clipPath(band, stroke=0, fill=0)
        canvas.linearGradient(0, 0, w, 0, (HexColor(self.palette.primary), HexColor(self.palette.secondary)), extend=True)
        canvas.setFillColor(HexColor(self.palette.metal))
        canvas.rect(0, 0, w, .3 * U, stroke=0, fill=1)
        canvas.restoreState()
        canvas.setFillColor(HexColor(on_colour(self.palette.primary, self.palette)))
        self.run.draw(canvas, 1.8 * U, (h - self.run.size * .7) / 2 + .1 * U)


class Grand(Flowable):  # type: ignore[misc]
    """The total, in the design's bar, ribbon or box."""
    def __init__(self, label: Run, amount: Run, style: str, palette: Palette) -> None:
        super().__init__()
        self.label, self.amount, self.style, self.palette = label, amount, style, palette

    def wrap(self, width: float, _: float) -> tuple[float, float]:
        self.width, self.height = width, 7 * U
        room = width - 7 * U - self.label.width
        if self.amount.width > room:
            size = self.amount.size * room / self.amount.width
            if size < MIN_AMOUNT_SIZE:
                raise UnsupportedPdf("Use browser print to show these amounts at a readable size")
            self.amount = self.amount._replace(size=size)
        return self.width, self.height

    def draw(self) -> None:
        canvas, w, h, p = self.canv, self.width, self.height, self.palette
        art, ink = Art(canvas, p), p.primary

        def place(point: Point) -> Point:
            return point[0] * w / 100, h - point[1] * h / 100

        if self.style == "ribbon":
            art.path("M3 0H100L97 100H0Z", place, fill="metal")
            ink = p.ink
        else:
            inset = .15 * U
            canvas.saveState()
            canvas.setStrokeColor(HexColor(p.metal))
            canvas.setLineWidth(.3 * U)
            canvas.setFillColor(HexColor(p.primary))
            filled = self.style == "bar"
            canvas.roundRect(inset, inset, w - 2 * inset, h - 2 * inset, .5 * U if filled else 0, stroke=1, fill=int(filled))
            canvas.restoreState()
            ink = on_colour(p.primary, p) if filled else p.primary
        canvas.setFillColor(HexColor(ink))
        self.label.draw(canvas, 2.4 * U, (h - self.label.size * .7) / 2)
        self.amount.draw(canvas, w - 2.4 * U - self.amount.width, (h - self.amount.size * .7) / 2)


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


class DesignPage:
    def __init__(self, draft: DraftContent, spec: TemplateSpec, type_: Type) -> None:
        self.draft, self.spec, self.type = draft, spec, type_
        self.palette = spec.palette
        self.display = DISPLAY[spec.typography.display]
        self.tracking = .16 if spec.typography.tracking == "wide" else .04
        self.centred = spec.layout in ("crest", "frame")
        self.inner = WIDTH - 2 * SIDE
        presentation = draft.presentation
        assert presentation is not None
        self.presentation = presentation
        self.seller = (draft.sender.name if draft.sender else "") or presentation.sender_label or "Your business"
        self.head = 44 * MM if spec.header != "none" else 30 * MM if spec.layout != "minimal" else 11 * U
        self.pad = (3 if self.centred else 4.2) * U

    # -- helpers

    def label(self, text: str) -> str:
        return text.upper() if self.spec.typography.labels == "upper" else text

    def text(self, value: str, size: float = 1.38, font: str = TEXT, *, align: int = 0, colour: str | None = None) -> Paragraph:
        markup, face = self.type.markup(value, font)
        style = ParagraphStyle("t", fontName=face, fontSize=size * U, leading=size * U * 1.4, alignment=align,
                               textColor=HexColor(colour or self.palette.ink), splitLongWords=True)
        return Paragraph(markup, style)

    def number(self, value: str, room: float, size: float = 1.42) -> Paragraph:
        natural = stringWidth(value, self.type.font(value, TEXT), size * U)
        fitted = min(size, size * room / natural) if natural else size
        if fitted * U < MIN_AMOUNT_SIZE:
            raise UnsupportedPdf("Use browser print to show these amounts at a readable size")
        return self.text(value, fitted, align=2)

    def tab(self, text: str) -> Tab:
        return Tab(self.type.run(self.label(text), self.display, 1.3 * U, self.tracking), self.palette)

    def table(self, rows: list[list[Flowable | list[Flowable] | str]], widths: list[float], commands: list[tuple],  # type: ignore[type-arg]
              pad: float = 0, repeat: int = 0) -> Table:
        table = Table(rows, colWidths=widths, repeatRows=repeat, hAlign="LEFT", splitInRow=1)
        table.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"),
                                   ("LEFTPADDING", (0, 0), (-1, -1), pad * U), ("RIGHTPADDING", (0, 0), (-1, -1), pad * U),
                                   ("TOPPADDING", (0, 0), (-1, -1), pad * U), ("BOTTOMPADDING", (0, 0), (-1, -1), pad * U), *commands]))
        return table

    def fields(self, entries: list[tuple[str, str]], width: float, label_colour: str) -> Table:
        rows: list[list[Flowable | list[Flowable] | str]] = [
            [self.text(self.label(name), 1.18, STRONG, colour=label_colour), self.text(value, 1.42, align=2)] for name, value in entries]
        rule = _mix(self.palette.metal, .55)
        return self.table(rows, [width * .45, width * .55],
                          [("LINEBELOW", (0, 0), (-1, -1), .12 * U, rule), ("TOPPADDING", (0, 0), (-1, -1), .6 * U),
                           ("BOTTOMPADDING", (0, 0), (-1, -1), .6 * U)])

    # -- canvas layers

    def paper(self, canvas: Canvas) -> None:
        canvas.setFillColor(HexColor(self.palette.paper))
        canvas.rect(0, 0, WIDTH, HEIGHT, stroke=0, fill=1)
        if self.presentation.background:
            picture = ImageReader(BytesIO(b64decode(self.presentation.background[len(WEBP_PREFIX):], validate=True)))
            canvas.drawImage(picture, 0, 0, WIDTH, HEIGHT)
        art = Art(canvas, self.palette)
        side = 56 * U
        art.shapes(self.spec, "watermark", 22 * U, HEIGHT * .64, side, side)
        draw_footer(art, self.spec)
        closing = self.type.run(CLOSING[self.spec.closing].upper(), self.display, 1.55 * U, .34)
        canvas.setFillColor(HexColor(self.palette.primary if self.spec.footer == "line" else on_colour(self.palette.primary, self.palette)))
        closing.draw(canvas, (WIDTH - closing.width) / 2, 2.8 * U)

    def first(self, canvas: Canvas, _: BaseDocTemplate) -> None:
        canvas.saveState()
        self.paper(canvas)
        draw_header(Art(canvas, self.palette), self.spec, wordmark=not self.presentation.logo_png)
        self.brand(canvas)
        canvas.restoreState()

    def later(self, canvas: Canvas, doc: BaseDocTemplate) -> None:
        canvas.saveState()
        self.paper(canvas)
        canvas.setFillColor(HexColor(self.palette.primary))
        notice = self.type.run(NOTICE, STRONG, 1.15 * U)
        notice.draw(canvas, SIDE, HEIGHT - 10 * MM)
        page = self.type.run(f"Page {doc.page}", STRONG, 1.15 * U)
        page.draw(canvas, WIDTH - SIDE - page.width, HEIGHT - 10 * MM)
        canvas.setStrokeColor(HexColor(self.palette.metal))
        canvas.setLineWidth(.22 * U)
        canvas.line(SIDE, HEIGHT - 12 * MM, WIDTH - SIDE, HEIGHT - 12 * MM)
        canvas.restoreState()

    def name_lines(self, room: float) -> list[Run]:
        """The whole business name, smaller when it is long. Without a logo it is the mark, so it starts larger."""
        words = self.seller.upper().split()
        sizes, tallest = ((4.0, 3.4, 2.8, 2.3, 1.9), 8.4) if self.presentation.logo_png else ((5.6, 4.4, 3.4, 2.8, 2.3, 1.9), 11.4)
        for size in sizes:
            lines: list[str] = []
            for word in words:
                joined = f"{lines[-1]} {word}" if lines else word
                if lines and self.type.run(joined, self.display, size * U, self.tracking).width <= room:
                    lines[-1] = joined
                else:
                    lines.append(word)
            runs = [self.type.run(line, self.display, size * U, self.tracking) for line in lines]
            if len(runs) * size <= tallest and all(run.width <= room for run in runs):
                return runs
        raise UnsupportedPdf("Use browser print for this business name")

    def brand(self, canvas: Canvas) -> None:
        p = self.palette
        # A ribbon sweeps under the name, so its crest starts at the top and a tagline stays clear of it.
        ribbon = self.centred and self.spec.header != "none" and self.spec.ornament == "ribbon"
        picture = self.presentation.logo_png
        side = (7.4 if ribbon else 8.6 if self.centred else 11) * U if picture else 0
        gap = (1 if self.centred else 2.4) * U if picture else 0
        names = self.name_lines(self.inner if self.centred else self.inner - side - gap - 12 * U)
        tagline = self.type.run(self.presentation.tagline.upper(), TEXT, 1.3 * U, .32) if self.presentation.tagline else None
        if tagline and tagline.width > self.inner - (0 if self.centred else side + gap):
            tagline = tagline._replace(space=0, size=max(5.5, tagline.size * .85))
        text_height = sum(run.size * 1.08 for run in names) + (2.2 * U if tagline else 0)
        block = side + gap + text_height if self.centred else max(side, text_height)
        top = HEIGHT - self.pad - (0 if ribbon else max(0, self.head - block) / 2)
        x = (WIDTH - side) / 2 if self.centred else SIDE
        if picture:
            self.logo(canvas, picture, x, top - (side if self.centred else (block + side) / 2), side)
        canvas.setFillColor(HexColor(on_colour(p.primary, p) if self.spec.header != "none" else p.ink))
        y = top - side - gap if self.centred else top - (block - text_height) / 2
        for run in [*names, *([tagline] if tagline else [])]:
            y -= run.size * .9 + (.9 * U if run is tagline else 0)
            run.draw(canvas, (WIDTH - run.width) / 2 if self.centred else SIDE + side + gap, y)
            y -= run.size * .18

    def logo(self, canvas: Canvas, logo_png: str, x: float, y: float, side: float) -> None:
        p = self.palette
        canvas.saveState()
        canvas.setFillColor(HexColor(p.paper))
        canvas.setStrokeColor(HexColor(p.metal))
        canvas.setLineWidth(.28 * U)
        canvas.roundRect(x, y, side, side, 1.4 * U, stroke=1, fill=1)
        canvas.restoreState()
        inset = .8 * U
        picture = ImageReader(BytesIO(b64decode(logo_png[len(PNG_PREFIX):], validate=True)))
        canvas.drawImage(picture, x + inset, y + inset, side - 2 * inset, side - 2 * inset, mask="auto", preserveAspectRatio=True)

    # -- content

    def heading(self) -> list[Flowable]:
        draft, invoice, p = self.draft, self.draft.invoice, self.palette
        entries = [("Estimate ref.", draft.draft_number or "Draft"), ("Estimate date", _day(invoice.issue_date)),
                   ("Proposed due date", _day(invoice.due_date))]
        if invoice.terms and len(invoice.terms) <= 40:
            entries.append(("Terms", invoice.terms))
        title = Title([(self.type.run("ESTIMATE", self.display, 7.4 * U, .04), HexColor(p.primary)),
                       (self.type.run("Draft, not a tax invoice", STRONG, 1.35 * U, .06), HexColor(p.ink))], self.centred)
        top_rule = ("LINEABOVE", (0, 0), (-1, 0), .22 * U, HexColor(p.metal))
        if not self.centred:
            meta = self.fields(entries, 38 * U, p.primary)
            meta.setStyle(TableStyle([top_rule]))
            return [self.table([[title, meta]], [self.inner - 38 * U, 38 * U], [])]
        cells: list[Flowable | list[Flowable] | str] = [
            [self.text(self.label(name), 1.18, STRONG, align=1, colour=p.primary), self.text(value, 1.42, align=1)] for name, value in entries]
        above = [Spacer(1, 1 * U)] if self.spec.header != "none" and self.spec.ornament == "ribbon" else []
        return [*above, title, Spacer(1, 1.4 * U), self.table([cells], [self.inner / len(cells)] * len(cells),
                [top_rule, ("LINEBELOW", (0, 0), (-1, -1), .12 * U, _mix(p.metal, .55))], pad=.6)]

    def parties(self) -> Table:
        def side(name: str, who: str, lines: list[str]) -> list[Flowable]:
            return [self.tab(name), Spacer(1, 1.1 * U), self.text(who, 2, self.display), Spacer(1, .4 * U), *(self.text(line) for line in lines)]
        customer = self.draft.customer
        half = (self.inner - 4 * U) / 2
        return self.table([[side("From", self.seller, _contact(self.draft.sender)), "",
                            side("Bill to", (customer.name if customer else "") or self.draft.client_name, _contact(customer))]],
                          [half, 4 * U, half], [])

    def items(self, totals: list[str], digits: int) -> Table:
        p, spec, invoice = self.palette, self.spec, self.draft.invoice
        solid = spec.table in ("solid", "metal")
        head_ink = on_colour(p.primary, p) if solid else p.primary
        shares = (.06, .45, .10, .19, .20)
        widths = [self.inner * share for share in shares]
        titles = ("No.", "Description", "Qty", "Unit price", f"Amount ({invoice.currency})")
        rows: list[list[Flowable | list[Flowable] | str]] = [
            [self.text(self.label(name), 1.2, self.display, align=align, colour=head_ink)
             for name, align in zip(titles, (1, 0, 2, 2, 2), strict=True)]]
        for i, (line, total) in enumerate(zip(invoice.items, totals, strict=True), 1):
            detail = [f"per {line.unit}" if line.unit else ""]
            if line.discount_amount is not None:
                detail.append("Fixed discount " + _amount(line.discount_amount, digits))
            elif Decimal(line.discount_percent):
                detail.append(f"{line.discount_percent}% discount")
            if Decimal(line.tax_percent) or line.tax_inclusive:
                detail.append(f"{line.tax_percent}% tax " + ("included" if line.tax_inclusive else "added"))
            words: list[Flowable] = [self.text(line.description, 1.42, STRONG)]
            if any(detail):
                words.append(self.text(", ".join(filter(None, detail)), 1.18))
            room = [width - 2.4 * U for width in widths]
            rows.append([self.text(str(i), 1.42, align=1), words, self.number(line.quantity, room[2]),
                         self.number(_amount(line.unit_price, digits), room[3]), self.number(_amount(total, digits), room[4])])
        commands: list[tuple] = [("LINEBELOW", (0, 1), (-1, -1), .12 * U, _mix(p.ink, .14))]  # type: ignore[type-arg]
        first, last = (0, 0), (-1, 0)
        if spec.table == "metal":
            commands += [("BACKGROUND", first, last, ["HORIZONTAL", HexColor(p.primary), HexColor(p.secondary)]),
                         ("LINEBELOW", first, last, .32 * U, HexColor(p.metal))]
        elif spec.table == "solid":
            commands.append(("BACKGROUND", first, last, HexColor(p.primary)))
        elif spec.table == "outline":
            commands += [(edge, first, last, .3 * U, HexColor(p.metal)) for edge in ("LINEABOVE", "LINEBELOW")]
        else:
            commands.append(("LINEBELOW", first, last, .2 * U, HexColor(p.ink)))
        if solid:
            commands += [("BACKGROUND", (0, row), (-1, row), _mix(p.metal_light, .16)) for row in range(2, len(rows), 2)]
        return self.table(rows, widths, commands, pad=1.1, repeat=1)

    def panels(self) -> PinBottom:
        draft, invoice = self.draft, self.draft.invoice
        notes = [f"Reference {draft.reference}" if draft.reference else "",
                 *(f"{name}: {value}" for name, value in (draft.custom_fields or {}).items()), invoice.notes,
                 invoice.terms if len(invoice.terms) > 40 else _terms_note(invoice.terms)]
        blocks: list[list[Flowable]] = []
        if draft.payment_instructions:
            blocks.append([self.tab("Payment details"), Spacer(1, .9 * U), self.text(draft.payment_instructions, 1.32)])
        blocks.append([self.tab("Notes & terms"), Spacer(1, .9 * U), *(self.text(note, 1.32) for note in notes if note),
                       Spacer(1, .8 * U), self.text(NOTICE, 1.15, STRONG, colour=self.palette.primary)])
        gap = 4 * U
        width = (self.inner - gap * (len(blocks) - 1)) / len(blocks)
        cells: list[Flowable | list[Flowable] | str] = [blocks[0]]
        widths = [width]
        for block in blocks[1:]:
            cells += ["", block]
            widths += [gap, width]
        flowing = [flowable for block in blocks for flowable in (*block, Spacer(1, 2 * U))]
        return PinBottom(self.table([cells], widths, []), flowing)

    def story(self) -> list[Flowable]:
        invoice, p = self.draft.invoice, self.palette
        totals = compute_totals(invoice)
        digits = len(totals.total.partition(".")[2])
        inclusive = any(line.tax_inclusive for line in invoice.items)
        entries = [("Quoted subtotal" if inclusive else "Subtotal", totals.subtotal)]
        if Decimal(totals.discount_total):
            entries.append(("Discount", totals.discount_total))
        if inclusive:
            entries.append(("Subtotal before tax", totals.taxable_total))
        if Decimal(totals.tax_total):
            entries.append(("Tax (included where marked)" if inclusive else "Tax", totals.tax_total))
        width = 46 * U
        grand = Grand(self.type.run("ESTIMATE TOTAL", self.display, 1.6 * U, .1),
                      self.type.run(f"{invoice.currency} {_amount(totals.total, digits)}", self.display, 2.6 * U), self.spec.totals, p)
        summary = self.table([["", [self.fields([(name, _amount(value, digits)) for name, value in entries], width, p.ink),
                                    Spacer(1, 1.2 * U), grand]]], [self.inner - width, width], [])
        gap = Spacer(1, 2.6 * U)
        return [NextPageTemplate("later"), *self.heading(), gap, self.parties(), gap,
                self.items([line.total for line in totals.lines], digits), gap, KeepTogether([summary]), gap, self.panels()]


def _render(draft: DraftContent, spec: TemplateSpec, repeatable: bool) -> bytes:
    glyphs = {name: load_face(name, FONT_FILE.with_name(name + ".ttf"), digest) for name, digest in FACES.items()}
    page = DesignPage(draft, spec, Type(glyphs, load_glyphs()))
    output = BytesIO()
    top = page.pad + page.head + 2.6 * U
    def frame(above: float) -> Frame:
        return Frame(SIDE, FOOT, page.inner, HEIGHT - FOOT - above, leftPadding=0, rightPadding=0, topPadding=0, bottomPadding=0)
    doc = BaseDocTemplate(output, pagesize=A4, title="Vayad draft estimate", author="Vayad", invariant=int(repeatable), pageTemplates=[
        PageTemplate("first", [frame(top)], onPage=page.first), PageTemplate("later", [frame(17 * MM)], onPage=page.later)])
    try:
        doc.build(page.story())
    except LayoutError:
        raise UnsupportedPdf("Use browser print for this draft layout") from None
    if output.tell() > MAX_PDF_BYTES:
        raise UnsupportedPdf("Use browser print for this draft size")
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


