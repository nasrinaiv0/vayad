"""The look of an invoice inside an email: its design's colors, the logo, the payment codes and the frame around them.

The colors, the logo and the codes come from the same rules as the PDF, so the email looks like the invoice. A mail
app may drop styles, block pictures or darken the page. So every color stands beside the text it belongs to, every
text reads on its own ground, and a picture brings its own background along.
"""
from __future__ import annotations

from base64 import b64decode, b64encode
from html import escape
from io import BytesIO
from math import ceil
from typing import NamedTuple

from PIL import Image, ImageChops, ImageColor

from .design_art import LogoMark, read_logo
from .design_pdf import CLOSING
from .designs import TemplateSpec, _mix, contrast, heading_ink, rule_ink
from .draft_snapshots import PNG_PREFIX, DraftContent
from .payment_methods import qr_code
from .templates import STANDARD_ID, registry

INK, WHITE = "#16191D", "#FFFFFF"
READABLE = 4.5
SANS = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"
SERIF = "Georgia,'Times New Roman',serif"  # stands in for the two serif faces of the designs, which an email can't bring
WIDTH = 600
LOGO, LONG_LOGO, LOGO_ROOM = 76, 90, 8  # 13 to 15 percent of the message, as the owner asked for the invoice
LOGO_LIMIT = 40_000
ONE_LINE = 30  # a name this long still fits beside the logo in larger letters, when the message is wide
LOGO_SIDE = 1024
CODE_SIDE, CODE_SQUARE, CODE_EDGE = 140, 2, 4  # at least two pixels for each square, and four empty squares around it, as scanners expect
TABLE = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"'


class Look(NamedTuple):
    paper: str
    ink: str
    muted: str
    hairline: str
    ground: str  # around the paper
    accent: str  # headings, and the outline of a payment button
    fill: str  # the design's own color: the head, the main button
    on_fill: str
    line: str  # the design's metal
    banded: bool  # the head stands on the design's color, otherwise on paper above a line
    table: tuple[str, str, str]  # the item table's head: ground, text, line
    total: tuple[str, str, str]
    display: str
    tracking: str
    closing: str


class Picture(NamedTuple):
    """A picture inside the message. It is shown by its ID, so nothing is loaded from the web."""
    name: str
    data: bytes
    width: int
    height: int
    soft: bool = False  # its corners are plain ground, so they may be rounded

    @property
    def file(self) -> dict[str, str]:
        return {"filename": f"{self.name}.png", "content": b64encode(self.data).decode(), "content_type": "image/png", "content_id": self.name}

    def tag(self, alt: str, look: Look, style: str = "") -> str:
        return (f'<img src="cid:{self.name}" width="{self.width}" height="{self.height}" alt="{escape(alt)}" '
                f'style="display:block;border:0;text-align:left;font-size:12px;line-height:15px;color:{look.ink};background:{look.paper};{style}">')


def on(ground: str, *wanted: str) -> str:
    """The first wanted text color that reads on this ground. Ink, white or black always does."""
    return next(color for color in (*wanted, INK, WHITE, "#000000") if contrast(color, ground) >= READABLE)


def _softer(ink: str, *grounds: str) -> str:
    choices = (_mix(ink, grounds[0], share) for share in (.36, .28, .2, .1))
    return next((color for color in choices if all(contrast(color, ground) >= READABLE for ground in grounds)), ink)


def _look(*, paper: str, ink: str, fill: str, line: str, accent: str, banded: bool, table: tuple[str, str, str],
          total: tuple[str, str, str], serif: bool, wide: bool, closing: str) -> Look:
    # The ground around the paper is a shade nearer to the ink. Ink that only just reads on the paper keeps the paper there.
    ground = next((shade for shade in (_mix(paper, ink, .06),) if contrast(ink, shade) >= READABLE), paper)
    return Look(paper, ink, _softer(ink, paper, ground), _mix(paper, ink, .13), ground, accent, fill, on(fill, paper, ink), line, banded,
                table, total, SERIF if serif else SANS, ".06em" if wide else ".02em", closing)


def _designed(spec: TemplateSpec) -> Look:
    # Capital letters, because the colors are compared as text.
    p = spec.palette.model_copy(update={name: color.upper() for name, color in spec.palette.model_dump().items()})
    if contrast(p.ink, p.paper) < READABLE:
        p = p.model_copy(update={"ink": INK, "paper": WHITE})
    accent, line, on_primary = on(p.paper, heading_ink(p), p.ink), rule_ink(p), on(p.primary, p.paper, p.ink)
    pale = _mix(p.paper, p.metal_light, .22)
    table = {"solid": (p.primary, on_primary, p.primary), "metal": (p.primary, on_primary, p.metal),
             "outline": (p.paper, accent, line), "minimal": (p.paper, accent, p.ink)}[spec.table]
    total = {"bar": (p.primary, on_primary, p.primary), "ribbon": (p.metal, on(p.metal, p.paper, p.ink), p.metal),
             "boxed": (pale, on(pale, accent, p.ink), line)}[spec.totals]
    return _look(paper=p.paper, ink=p.ink, fill=p.primary, line=line, accent=accent, banded=spec.header != "none", table=table, total=total,
                 serif=spec.typography.display != "nunito", wide=spec.typography.tracking == "wide", closing=CLOSING[spec.closing])


def _catalog(template_id: str) -> Look:
    color = registry.designs[template_id].accent
    solid = (color, on(color, WHITE), color)
    return _look(paper=WHITE, ink=INK, fill=color, line=color, accent=on(WHITE, color), banded=False, table=solid, total=solid,
                 serif=False, wide=False, closing="")


STANDARD = _catalog(STANDARD_ID)


def look_of(draft: DraftContent) -> Look:
    """The colors of the invoice's own design, with the person's changes. A color that would not read is not used for text."""
    view = draft.presentation
    if view is not None and view.design is not None:
        return _designed(view.design)
    return _catalog(view.catalog_template.id) if view is not None and view.catalog_template is not None else STANDARD


# ---- Pictures --------------------------------------------------------------------------------------

def _read(logo_png: str) -> LogoMark | None:
    """A stored logo is a small PNG. Anything else is refused before it is unpacked."""
    if not logo_png.startswith(PNG_PREFIX):
        return None
    try:
        with Image.open(BytesIO(b64decode(logo_png[len(PNG_PREFIX):], validate=True)), formats=["PNG"]) as picture:
            if max(picture.size) > LOGO_SIDE or getattr(picture, "is_animated", False):
                return None
        return read_logo(logo_png)
    except (OSError, SyntaxError, ValueError, Image.DecompressionBombError):
        return None


def _small_png(picture: Image.Image) -> bytes:
    output = BytesIO()
    picture.save(output, "PNG", optimize=True)
    if output.tell() > LOGO_LIMIT:
        output = BytesIO()
        picture.quantize(256).save(output, "PNG", optimize=True)
    return output.getvalue()


def logo_picture(draft: DraftContent, look: Look) -> Picture | None:
    """The invoice's logo, drawn anew on the design's paper. It keeps that ground when a mail app turns the page dark."""
    stored = draft.presentation.logo_png if draft.presentation else None
    mark = _read(stored) if stored else None
    if mark is None or mark.logo.getchannel("A").getbbox() is None:  # nothing to see: an empty tile is no mark
        return None
    tiled = look.banded or mark.light
    edge = LOGO_ROOM if tiled else 0
    wide = mark.logo.width > mark.logo.height * 1.6
    scale = min(((LONG_LOGO if wide else LOGO) - 2 * edge) / mark.logo.width, (LOGO - 2 * edge) / mark.logo.height)
    width, height = max(1, round(mark.logo.width * scale)), max(1, round(mark.logo.height * scale))
    logo = mark.logo.resize((2 * width, 2 * height), Image.Resampling.LANCZOS)
    # As on the PDF: a light logo stands on the design's color, and a logo saved on white takes the color of the paper.
    color = look.fill if mark.light else look.paper
    flat = Image.new("RGBA", logo.size, color if mark.light else WHITE)
    flat.alpha_composite(logo)
    drawn = flat.convert("RGB") if mark.light else ImageChops.multiply(flat.convert("RGB"), Image.new("RGB", logo.size, color))
    side = (LOGO, LOGO) if tiled and not wide else (width + 2 * edge, height + 2 * edge)
    tile = Image.new("RGB", (2 * side[0], 2 * side[1]), color)
    tile.paste(drawn, (side[0] - width, side[1] - height))
    corners = [tile.getpixel((x, y)) for x in (0, tile.width - 1) for y in (0, tile.height - 1)]
    return Picture("logo", _small_png(tile), *side, all(corner == ImageColor.getrgb(color) for corner in corners))


def code_picture(code: str, number: int) -> Picture:
    """The same code as on the PDF, black on white."""
    symbol = qr_code(code)
    squares = len(symbol.matrix) + 2 * CODE_EDGE
    side = max(CODE_SIDE, CODE_SQUARE * squares)
    output = BytesIO()
    symbol.save(output, kind="png", scale=ceil(2 * side / squares), border=CODE_EDGE)
    return Picture(f"pay-{number}", output.getvalue(), side, side)


# ---- Frame -----------------------------------------------------------------------------------------

def head(look: Look, seller: str, logo: Picture | None) -> str:
    """The top of the message: the logo and the name, as on the invoice. Without a logo the name is the mark, so it is larger."""
    ground, ink = (look.fill, look.on_fill) if look.banded else (look.paper, look.accent)
    size = (16 if len(seller) > 14 else 21) if logo else 28 if len(seller) <= 14 else 23
    name = (f'<div dir="auto"{' class="n"' if logo and len(seller) <= ONE_LINE else ""} style="text-align:left;color:{ink};font-family:{look.display};font-size:{size}px;line-height:{round(size * 1.3)}px;'
            f'font-weight:700;letter-spacing:{look.tracking};text-transform:uppercase;word-break:break-word">{escape(seller)}</div>')
    if logo:
        picture = logo.tag("Logo", look, "border-radius:12px" if logo.soft else "")
        name = (f'{TABLE}><tr><td width="{logo.width}" valign="middle" style="width:{logo.width}px">{picture}</td>'
                f'<td valign="middle" style="padding:0 0 0 16px">{name}</td></tr></table>')
    return (f'<tr><td class="g" bgcolor="{ground}" style="padding:22px 28px;background:{ground};border-bottom:3px solid {look.line}">'
            f'{name}</td></tr>')


def button(href: str, words: str, look: Look, *, filled: bool = False) -> str:
    """All of it can be pressed. The cell carries the shape too, for mail apps that ignore space around a link."""
    ground, ink, edge = (look.fill, look.on_fill, look.fill) if filled else (look.paper, look.accent, look.accent)
    size, room = (17, "14px 28px") if filled else (15, "11px 20px")
    return (f'<table{' class="b"' if filled else ""} role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate"><tr>'
            f'<td bgcolor="{ground}" style="background:{ground};border:1px solid {edge};border-radius:10px;mso-padding-alt:{room}">'
            f'<a href="{escape(href)}" rel="noopener noreferrer" style="display:block;padding:{room};border-radius:9px;background:{ground};color:{ink};'
            f'font-family:{SANS};font-size:{size}px;line-height:22px;font-weight:600;text-align:center;text-decoration:none"><span dir="auto">{escape(words)}</span></a>'
            f'</td></tr></table>')


def written(words: str) -> str:
    """What the person wrote to the client."""
    return (f'<tr><td class="g" style="padding:26px 28px;font-size:16px;line-height:26px;word-break:break-word;text-wrap:pretty">'
            f'<div dir="auto">{escape(words).replace(chr(10), "<br>")}</div></td></tr>')


def closing_band(look: Look) -> str:
    """The last words of the invoice, on its color again."""
    if not look.closing:
        return ""
    ground, ink = (look.fill, look.on_fill) if look.banded else (look.paper, look.accent)
    return (f'<tr><td class="g" align="center" bgcolor="{ground}" style="padding:16px 28px;background:{ground};border-top:1px solid {look.line};color:{ink};'
            f'font-family:{look.display};font-size:14px;line-height:20px;letter-spacing:.03em">{look.closing}</td></tr>')


def card(look: Look, rows: str) -> str:
    return (f'<div style="margin:0 0 12px;background:{look.paper};border:1px solid {look.hairline};border-radius:16px;overflow:hidden">'
            f'{TABLE} bgcolor="{look.paper}" style="background:{look.paper};color:{look.ink};font-family:{SANS};text-align:left">{rows}</table></div>')


def message(look: Look, *, title: str, preheader: str, content: str, closing: str, width: int = WIDTH) -> str:
    """`closing` is HTML. The style block only fits margins and the main button to a phone, and the name and
    a long total to a wide window. Without it everything still fits."""
    return f"""<!DOCTYPE html>
<html lang="en" dir="ltr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only"><title>{escape(title)}</title>
<style>:root{{color-scheme:light only}}@media(max-width:480px){{.g{{padding-left:20px!important;padding-right:20px!important}}.l{{padding-left:20px!important}}.r{{padding-right:20px!important}}.o{{padding:12px 8px!important}}.b{{width:100%!important}}}}
@media(min-width:600px){{.n{{font-size:20px!important;line-height:27px!important}}.t{{font-size:30px!important;line-height:36px!important}}}}</style></head>
<body style="margin:0;padding:0;background:{look.ground};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;color:{look.ink}">{escape(preheader)}</div>
{TABLE} bgcolor="{look.ground}" style="background:{look.ground}"><tr><td class="o" align="center" style="padding:28px 12px">
<table role="presentation" width="{width}" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:{width}px"><tr><td>
{content}
<div class="g" style="padding:8px 28px 0;color:{look.muted};font-family:{SANS};font-size:13px;line-height:20px;text-align:center;word-break:break-word">{closing}</div>
</td></tr></table></td></tr></table></body></html>"""
