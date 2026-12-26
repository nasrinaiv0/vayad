"""The premium artwork on a PDF canvas: the shared vector file, generated shapes and the logo.

The browser draws the same file (Artwork.tsx) and reads logos the same way (logoMark.ts).
"""
from __future__ import annotations

from base64 import b64decode
from collections.abc import Callable
from io import BytesIO
from pathlib import Path
from typing import Annotated, Literal, NamedTuple

from PIL import Image, ImageChops, ImageFilter, ImageStat
from pydantic import Field, TypeAdapter
from reportlab.lib.colors import Color, HexColor  # type: ignore[import-untyped]
from reportlab.lib.pagesizes import A4  # type: ignore[import-untyped]
from reportlab.lib.utils import ImageReader  # type: ignore[import-untyped]
from reportlab.pdfgen.canvas import Canvas  # type: ignore[import-untyped]

from .designs import Ink, Palette, TemplateSpec, backdrop_strength, contrast, heading_ink
from .domain import StrictModel
from .draft_snapshots import PNG_PREFIX
from .pdf_document import UnsupportedPdf
from .svg_path import Point, parse_path

WIDTH, HEIGHT = A4
U = WIDTH / 100  # one page-width unit, as `cqi` in premium.css
MM = WIDTH / 210
# Artwork behind the text stays a hint. The same values are in Artwork.tsx.
WATERMARK, IN_FIELD, LINES_IN_FIELD, LINES_ON_PAPER = .12, .3, .15, .09

Place = Callable[[Point], Point]
Header = Literal["full", "angled", "arched", "none"]
Footer = Literal["full", "angled", "wave", "line"]
Ornament = Literal["ribbon", "deco", "botanical", "geometric", "wave", "none"]


class Layer(StrictModel):
    d: str
    fill: Ink | Literal["metal_light"] = "none"
    stroke: Ink | Literal["metal_light"] = "none"
    width: Annotated[float, Field(ge=0)] = 0
    opacity: Annotated[float, Field(gt=0, le=1)] = 1
    clip: bool = False


class Artwork(StrictModel):
    """contracts/templates/premium-art.json, in page millimetres."""
    width: Literal[210]
    height: Literal[297]
    header: Literal[52]
    footer: Literal[60]
    fields: dict[Header, str]
    reversed: str
    frame: str
    top: dict[Ornament, dict[Header, list[Layer]]]
    bottom: dict[Footer, list[Layer]]
    bottomOrnament: dict[Ornament, dict[Footer, list[Layer]]]


ARTWORK = TypeAdapter(Artwork).validate_json(
    (Path(__file__).resolve().parents[2] / "contracts/templates/premium-art.json").read_bytes())


def on_colour(band: str, palette: Palette) -> str:
    return palette.paper if contrast(band, palette.paper) >= contrast(band, palette.ink) else palette.ink


def tint(colour: str, share: float) -> Color:
    base = HexColor(colour)
    return Color(base.red, base.green, base.blue, alpha=share)


def from_top(point: Point) -> Point:
    return point[0] * MM, HEIGHT - point[1] * MM


def from_bottom(point: Point) -> Point:
    return point[0] * MM, (ARTWORK.footer - point[1]) * MM


# ---- Logo ------------------------------------------------------------------------------------------

OPAQUE, ALIKE, GAIN, LIGHT, FAINT, LONG, TILE = 250, 24, 3, 200, 24, 2.2, 235
# A logo is drawn as lines at this size, with room around it for the outermost line.
DRAWN, ROOM, QUIET = 256, 2, 36


class LogoMark(NamedTuple):
    """A logo without empty edges. `lines` is the logo as a fine drawing; a long one is mostly words, so it has none."""
    logo: Image.Image
    lines: Image.Image | None
    light: bool


def _backing(image: Image.Image) -> tuple[int, int, int] | None:
    """The one colour behind the logo, when it fills the corners or the middle of every side."""
    right, bottom, mid_x, mid_y = image.width - 1, image.height - 1, image.width >> 1, image.height >> 1
    for spots in (((0, 0), (right, 0), (0, bottom), (right, bottom)), ((mid_x, 0), (mid_x, bottom), (0, mid_y), (right, mid_y))):
        colours = [image.getpixel(spot) for spot in spots]
        first = colours[0]
        assert isinstance(first, tuple)
        if all(isinstance(c, tuple) and c[3] >= OPAQUE and all(abs(c[i] - first[i]) <= ALIKE for i in range(3)) for c in colours):
            return int(first[0]), int(first[1]), int(first[2])
    return None


def edges(picture: Image.Image) -> Image.Image:
    """Where neighbouring colours differ. A solid logo is one big block when filled, but always has lines."""
    apart = ImageChops.difference(picture.filter(ImageFilter.MaxFilter(3)), picture.filter(ImageFilter.MinFilter(3))).split()
    return ImageChops.lighter(ImageChops.lighter(apart[0], apart[1]), apart[2]).point([max(0, min(255, (v - QUIET) * GAIN)) for v in range(256)])


def _engrave(logo: Image.Image, light: bool) -> Image.Image:
    scale = DRAWN / max(logo.size)
    size = (max(1, round(logo.width * scale)), max(1, round(logo.height * scale)))
    ground = Image.new("RGBA", (size[0] + 2 * ROOM, size[1] + 2 * ROOM), (0, 0, 0, 255) if light else (255, 255, 255, 255))
    ground.alpha_composite(logo.resize(size, Image.Resampling.BILINEAR), (ROOM, ROOM))
    return edges(ground.convert("RGB"))


def read_logo(logo_png: str) -> LogoMark:
    """The logo without what is behind it: its transparency, or whatever differs from the colour around it."""
    with Image.open(BytesIO(b64decode(logo_png[len(PNG_PREFIX):], validate=True))) as source:
        image = source.convert("RGBA")
    alpha, colour, behind = image.getchannel("A"), image.convert("RGB"), _backing(image)
    shape = alpha
    if behind:
        red, green, blue = ImageChops.difference(colour, Image.new("RGB", image.size, behind)).split()
        apart = ImageChops.lighter(ImageChops.lighter(red, green), blue).point([min(255, v * GAIN) for v in range(256)])
        shape = ImageChops.multiply(apart, alpha)
    solid = alpha.point([255 if v >= 128 else 0 for v in range(256)])
    light = behind is None and solid.getbbox() is not None and ImageStat.Stat(colour.convert("L"), solid).mean[0] > LIGHT
    # A coloured tile keeps its edges. Empty or white space around a logo doesn't count towards its size.
    seen = alpha if behind and min(behind) < TILE else shape
    area = seen.point([255 if v >= FAINT else 0 for v in range(256)]).getbbox() or (0, 0, image.width, image.height)
    width, height = area[2] - area[0], area[3] - area[1]
    is_long = width > height * LONG or height > width * LONG * 1.5
    logo = image.crop(area)
    return LogoMark(logo, None if is_long else _engrave(logo, light), light)


# ---- Drawing ---------------------------------------------------------------------------------------

class Art:
    def __init__(self, canvas: Canvas, spec: TemplateSpec, mark: LogoMark | None = None) -> None:
        self.canvas, self.spec, self.palette, self.mark = canvas, spec, spec.palette, mark
        self.field = ARTWORK.fields[spec.header]
        self.reversed = mark is not None and mark.light

    def trace(self, d: str, place: Place) -> object:
        try:
            segments = parse_path(d)
        except (ValueError, ZeroDivisionError):
            raise UnsupportedPdf("Use browser print for this custom design") from None
        path = self.canvas.beginPath()
        for kind, raw in segments:
            spots = [place(p) for p in raw]
            if kind == "M":
                path.moveTo(*spots[0])
            elif kind == "L":
                path.lineTo(*spots[0])
            elif kind == "C":
                path.curveTo(*spots[0], *spots[1], *spots[2])
            else:
                path.close()
        return path

    def path(self, d: str, place: Place, *, fill: str = "none", stroke: str = "none", width: float = 0, opacity: float = 1) -> None:
        canvas, path = self.canvas, self.trace(d, place)
        canvas.saveState()
        # The colour carries the opacity: setting a colour puts an earlier alpha back to 1.
        if fill != "none":
            canvas.setFillColor(tint(getattr(self.palette, fill), opacity))
        if stroke != "none":
            canvas.setStrokeColor(tint(getattr(self.palette, stroke), opacity))
            canvas.setLineWidth(width)
        canvas.drawPath(path, stroke=int(stroke != "none" and width > 0), fill=int(fill != "none"))
        canvas.restoreState()

    def layers(self, layers: list[Layer], place: Place) -> None:
        for layer in layers:
            self.canvas.saveState()
            if layer.clip:
                self.canvas.clipPath(self.trace(self.field or ARTWORK.reversed, from_top), stroke=0, fill=0)
            self.path(layer.d, place, fill=layer.fill, stroke=layer.stroke, width=layer.width * MM, opacity=layer.opacity)
            self.canvas.restoreState()

    def shapes(self, zone: str, left: float, top: float, width: float, height: float, strength: float) -> None:
        """Generated shapes live in a 0-100 box, are cut at its edge and keep their line width. The box is in points."""
        own = [s for s in self.spec.shapes if s.zone == zone]
        if not own:
            return
        self.canvas.saveState()
        edge = self.canvas.beginPath()
        edge.rect(left, top - height, width, height)
        self.canvas.clipPath(edge, stroke=0, fill=0)
        for s in own:
            self.path(s.d, lambda p: (left + p[0] * width / 100, top - p[1] * height / 100), fill=s.fill, stroke=s.stroke,
                      width=s.stroke_width * .75, opacity=s.opacity * strength)
        self.canvas.restoreState()

    def picture(self, image: Image.Image, x: float, y: float, width: float, height: float, anchor: str = "c") -> None:
        self.canvas.drawImage(ImageReader(image), x, y, width, height, mask="auto", preserveAspectRatio=True, anchor=anchor)

    def engraving(self, left: float, top: float, side: float, colour: str, opacity: float) -> None:
        """The logo's lines in one faint colour, in millimetres from the top left."""
        if self.mark is None or self.mark.lines is None:
            return
        shape = self.mark.lines.point([round(v * opacity) for v in range(256)])
        base = HexColor(colour)
        stamp = Image.new("RGBA", shape.size, tuple(round(c * 255) for c in (base.red, base.green, base.blue)))
        stamp.putalpha(shape)
        self.picture(stamp, left * MM, HEIGHT - (top + side) * MM, side * MM, side * MM)

    # -- page layers

    @property
    def title_ink(self) -> str:
        p = self.palette
        if self.field:
            return on_colour(p.secondary if self.reversed else p.primary, p)
        return on_colour(p.primary, p) if self.reversed else heading_ink(p)

    @property
    def name_ink(self) -> str:
        return on_colour(self.palette.primary, self.palette) if self.reversed else heading_ink(self.palette)

    def page(self, plain: bool) -> None:
        """Behind the text of every page. `plain` means a picture is already there."""
        strength = backdrop_strength(self.spec)
        if strength:
            self.shapes("watermark", 46 * MM, HEIGHT - 107 * MM, 118 * MM, 118 * MM, WATERMARK * strength)
        if strength and not plain and not any(s.zone == "watermark" for s in self.spec.shapes):
            self.engraving(59, 128, 92, self.palette.primary, LINES_ON_PAPER * strength)
        if self.spec.layout == "frame":
            self.path(ARTWORK.frame, from_top, stroke="metal", width=.5 * MM)
        self.layers(ARTWORK.bottom[self.spec.footer], from_bottom)
        self.layers(ARTWORK.bottomOrnament[self.spec.ornament][self.spec.footer], from_bottom)
        self.shapes("footer", 0, 18 * MM, WIDTH, 18 * MM, IN_FIELD)
        self.shapes("corner_br", 150 * MM, 60 * MM, 60 * MM, 60 * MM, WATERMARK)

    def header(self) -> None:
        canvas = self.canvas
        if self.reversed:
            self.path(ARTWORK.reversed, from_top, fill="primary")
        if self.field:
            self.path(self.field, from_top, fill="secondary" if self.reversed else "primary")
        self.shapes("corner_tl", 0, HEIGHT, 60 * MM, 60 * MM, WATERMARK)
        canvas.saveState()
        if self.field:
            canvas.clipPath(self.trace(self.field, from_top), stroke=0, fill=0)
        self.shapes("header", 122 * MM, HEIGHT, 88 * MM, ARTWORK.header * MM, IN_FIELD)
        canvas.restoreState()
        self.layers(ARTWORK.top[self.spec.ornament][self.spec.header], from_top)
        # Without a coloured ground the title stands on clean paper: cut off there, the logo would leave a hard edge.
        if ground := self.field or (ARTWORK.reversed if self.reversed else ""):
            canvas.saveState()
            canvas.clipPath(self.trace(ground, from_top), stroke=0, fill=0)
            self.engraving(146, -4, 72, self.title_ink, LINES_IN_FIELD)
            canvas.restoreState()

    def logo(self) -> None:
        """Printed straight on the page: a logo saved on white takes the colour of the paper."""
        if self.mark is None:
            return
        self.canvas.saveState()
        if not self.reversed:
            self.canvas.setBlendMode("Multiply")
        self.picture(self.mark.logo, 6.6 * U, HEIGHT - 18.9 * U, 15 * U, 13 * U, anchor="w")
        self.canvas.restoreState()

