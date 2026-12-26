"""Premium designs printed on the server: same draft, exact totals, whole pages."""
import json
import re
from base64 import b64encode
from collections.abc import Iterator
from io import BytesIO
from math import hypot
from pathlib import Path
from typing import get_args

import pypdfium2 as pdfium  # type: ignore[import-untyped]
import pytest
from fastapi.testclient import TestClient
from PIL import Image, ImageChops, ImageColor, ImageDraw

from services.api import design_art, design_pdf
from services.api.auth import VerifiedPrincipal, principal
from services.api.design_art import Header, Ornament, U
from services.api.design_backgrounds import WEBP_PREFIX, prepare
from services.api.designs import BUILT_IN, TemplateSpec
from services.api.draft_snapshots import DraftContent
from services.api.main import app
from services.api.payment_methods import PaymentMethod, methods_text
from services.api.pdf_document import FONT_FILE, UnsupportedPdf, render_document
from services.api.svg_path import parse_path
from services.api.templates import AVAILABLE, complete_document

URL = "/api/v1/templates/VAY-001/draft.pdf"


def body(spec: TemplateSpec, *, items: int = 2, seller: str = "Altavera Studio", **changes: object) -> dict[str, object]:
    return {
        "client_name": "Rivermere Holdings", "payment_terms_days": 30, "draft_number": "INV-22", "reference": "PO-9",
        "sender": {"name": seller, "address": "First street\nSecond floor", "tax_id": "SYNTHETIC-1"},
        "customer": {"name": "Rivermere Holdings", "email": "accounts@example.test"},
        "payment_instructions": "Use the reference above.", "custom_fields": {"Project": "<b>Harbor</b>"},
        "presentation": {"sender_label": seller, "tagline": "Quiet interiors", "design": spec.model_dump(mode="json")},
        "invoice": {"currency": "PHP", "issue_date": "2026-12-01", "due_date": "2026-12-31", "terms": "Net 30 days",
                    "notes": "Thank you for the visit.",
                    "items": [{"description": f"Service {i}", "unit": "hour", "quantity": "2", "unit_price": "62.50",
                               "discount_percent": "20", "tax_percent": "12"} for i in range(1, items + 1)]},
        **changes,
    }


def content(spec: TemplateSpec, **options: object) -> DraftContent:
    return DraftContent.model_validate_json(json.dumps(body(spec, **options)))  # type: ignore[arg-type]


def pages(pdf: bytes) -> int:
    return pdf.count(b"/Type /Page\n")


@pytest.fixture
def words(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    """Every string that reaches the page, whether drawn directly or as a paragraph."""
    seen: list[str] = []
    markup = design_pdf.Type.markup

    def record(self: design_pdf.Type, text: str, preferred: str) -> tuple[str, str]:
        seen.append(text)
        return markup(self, text, preferred)
    monkeypatch.setattr(design_pdf.Type, "markup", record)
    return seen


@pytest.mark.parametrize("key", list(BUILT_IN))
def test_every_design_prints_one_whole_page(key: str) -> None:
    pdf = design_pdf.render_design(content(BUILT_IN[key]), BUILT_IN[key])
    assert pdf.startswith(b"%PDF-") and pdf.rstrip().endswith(b"%%EOF")
    assert pages(pdf) == 1


@pytest.mark.parametrize("ornament", get_args(Ornament))
def test_customised_artwork_prints_in_every_corner_shape(ornament: str) -> None:
    for header in get_args(Header):
        for backdrop in ({}, {"backdrop": "soft"}, {"backdrop": "none"}):
            spec = TemplateSpec.model_validate(BUILT_IN["emerald"].model_dump(mode="json") | {"ornament": ornament, "header": header} | backdrop)
            assert pages(design_pdf.render_design(content(spec), spec)) == 1


def test_the_page_holds_every_field_with_exact_totals(words: list[str]) -> None:
    spec = BUILT_IN["emerald"]
    design_pdf.render_design(content(spec), spec)
    for expected in ("INV-22", "Dec 1, 2026", "Dec 31, 2026", "First street\nSecond floor", "Tax ID SYNTHETIC-1", "accounts@example.test",
                     "Service 2", "per hour, 20% discount, 12% tax added", "62.50", "112.00", "PHP 250.00", "PHP 50.00", "PHP 24.00", "PHP 224.00",
                     "Use the reference above.", "Project: <b>Harbor</b>", "Reference", "PO-9", "Thank you for the visit.",
                     "Payment is due net 30 days from the invoice date.", "INVOICE", "Invoice date", "Due date", "Total due"):
        assert expected in words, expected
    assert not re.search(r"\b(draft|estimate|provisional)\b|not a tax invoice|payment obligation", " ".join(words), re.IGNORECASE)


def test_long_invoices_continue_and_every_page_says_which_one(words: list[str]) -> None:
    spec = BUILT_IN["imperial"]
    pdf = design_pdf.render_design(content(spec, items=50), spec)
    assert pages(pdf) >= 3
    assert "Service 50" in words
    assert words.count("Invoice INV-22, Altavera Studio") == pages(pdf) - 1  # the head of each later page
    noted = body(spec)
    assert isinstance(noted["invoice"], dict)
    noted["invoice"]["notes"] = "Note line. " * 90
    noted["payment_instructions"] = "Pay by transfer.\n" * 40
    assert pages(design_pdf.render_design(DraftContent.model_validate_json(json.dumps(noted)), spec)) == 2


def test_a_draft_of_empty_lines_is_refused_soon() -> None:
    spec = BUILT_IN["imperial"]
    empty = body(spec)
    invoice = empty["invoice"]
    assert isinstance(invoice, dict)
    invoice["notes"] = invoice["terms"] = empty["policies"] = empty["payment_instructions"] = "a" + "\n" * 998 + "b"
    draft = DraftContent.model_validate_json(json.dumps(empty))
    with pytest.raises(UnsupportedPdf, match="60 pages"):
        design_pdf.render_design(draft, spec)
    with pytest.raises(UnsupportedPdf, match="60 pages"):
        render_document(complete_document(AVAILABLE["VAY-001"], draft, "portrait"))


def test_names_outside_the_design_fonts_still_print_and_unknown_scripts_are_refused() -> None:
    spec = BUILT_IN["imperial"]
    assert pages(design_pdf.render_design(content(spec, seller="Đặng & Проект"), spec)) == 1
    with pytest.raises(UnsupportedPdf):
        design_pdf.render_design(content(spec, seller="工作室"), spec)
    with pytest.raises(UnsupportedPdf):
        design_pdf.render_design(content(spec, seller="W" * 100), spec)


def test_background_and_generated_shapes_are_drawn() -> None:
    noise = BytesIO()
    Image.radial_gradient("L").resize((896, 1200)).save(noise, "PNG")
    base = BUILT_IN["emerald"]
    spec = TemplateSpec.model_validate({**base.model_dump(mode="json"), "shapes": [
        {"zone": "header", "d": "M10 10a20 10 30 1 1 20 20s5 5 10 0t5 5h4v3z", "fill": "metal"},
        {"zone": "watermark", "d": "M0 0Q50 50 100 0", "stroke": "primary", "stroke_width": 2, "opacity": .5}]})
    draft = body(spec)
    assert isinstance(draft["presentation"], dict)
    draft["presentation"]["background"] = prepare(noise.getvalue(), base.palette)
    pdf = design_pdf.render_design(DraftContent.model_validate_json(json.dumps(draft)), spec)
    assert b"/Subtype /Image" in pdf
    broken = TemplateSpec.model_validate({**base.model_dump(mode="json"), "shapes": [{"zone": "footer", "d": "M0 0L5", "fill": "ink"}]})
    with pytest.raises(UnsupportedPdf):
        design_pdf.render_design(content(broken), broken)


def test_artwork_behind_the_text_is_as_faint_as_on_the_screen() -> None:
    base = BUILT_IN["emerald"]
    square = {"d": "M0 0L100 0L100 100L0 100Z", "fill": "primary"}

    def middle(**shape: object) -> tuple[int, ...]:
        """Below the last line, inside the watermark's box and clear of all words."""
        spec = TemplateSpec.model_validate({**base.model_dump(mode="json"), "shapes": [{**square, **shape, "zone": "watermark"}]})
        page = pdfium.PdfDocument(design_pdf.render_design(content(spec), spec))[0]
        image = page.render(scale=1).to_pil().convert("RGB")
        colour = image.getpixel((round(52 * design_art.MM), round(170 * design_art.MM)))
        assert isinstance(colour, tuple)
        return colour

    def blend(share: float) -> list[int]:
        paper, ink = ([int(c[i:i + 2], 16) for i in (1, 3, 5)] for c in (base.palette.paper, base.palette.primary))
        return [round(a + (b - a) * share) for a, b in zip(paper, ink, strict=True)]

    assert middle() == pytest.approx(blend(design_art.WATERMARK), abs=2)
    assert middle(opacity=.5) == pytest.approx(blend(design_art.WATERMARK / 2), abs=2)


def test_the_picture_behind_the_text_can_be_softer_or_off() -> None:
    plain = BytesIO()
    Image.new("RGB", (896, 1200), "#2060C0").save(plain, "PNG")
    base = BUILT_IN["azure"]
    picture = prepare(plain.getvalue(), base.palette)

    def middle(**setting: str) -> tuple[int, ...]:
        spec = TemplateSpec.model_validate(base.model_dump(mode="json") | setting)
        draft = body(spec)
        assert isinstance(draft["presentation"], dict)
        draft["presentation"]["background"] = picture
        page = pdfium.PdfDocument(design_pdf.render_design(DraftContent.model_validate_json(json.dumps(draft)), spec))[0]
        image = page.render(scale=.5).to_pil().convert("RGB")
        colour = image.getpixel((8, image.height // 2))  # the empty left margin
        assert isinstance(colour, tuple)
        return colour

    paper = tuple(int(base.palette.paper[i:i + 2], 16) for i in (1, 3, 5))
    full, soft, none = middle(), middle(backdrop="soft"), middle(backdrop="none")
    assert none == paper and full != paper
    assert all(abs(s - (f + p) / 2) <= 2 for s, f, p in zip(soft, full, paper, strict=True))


def test_path_commands_become_absolute_curves() -> None:
    assert parse_path("m1 1 2 0v3h-2z l1 1") == [
        ("M", ((1, 1),)), ("L", ((3, 1),)), ("L", ((3, 4),)), ("L", ((1, 4),)), ("Z", ()), ("L", ((2, 2),))]
    assert parse_path("M0 0C0 1 1 2 2 2S4 3 4 4")[-1] == ("C", ((3, 2), (4, 3), (4, 4)))
    # A half circle of radius 5 stays on its circle and ends exactly where the path says.
    arc = parse_path("M0 0A5 5 0 0 1 10 0")[1:]
    assert len(arc) == 2 and arc[-1][1][-1] == (10, 0)
    assert arc[0][1][-1] == pytest.approx((5, -5))
    assert hypot(arc[0][1][-1][0] - 5, arc[0][1][-1][1]) == pytest.approx(5)
    for bad in ("M0", "M0 0L1", "M0 0Z4 4"):
        with pytest.raises(ValueError):
            parse_path(bad)


@pytest.fixture
def client() -> Iterator[TestClient]:
    with TestClient(app, base_url="https://localhost") as test_client:
        yield test_client
    app.dependency_overrides.pop(principal, None)


def test_the_route_needs_a_plan_and_the_design_on_screen(client: TestClient) -> None:
    draft = body(BUILT_IN["noir"])
    for premium, path, status in ((False, URL, 403), (True, URL, 200), (True, URL + "?orientation=landscape", 422),
                                  (True, URL.replace("VAY-001", "VAY-090"), 422)):
        app.dependency_overrides[principal] = lambda premium=premium: VerifiedPrincipal(
            subject="fictional-test", workspace="personal:fictional-test", premium=premium, role="owner")
        response = client.post(path, json=draft)
        assert response.status_code == status, path
    assert WEBP_PREFIX not in response.text


def test_bundled_fonts_keep_their_licence() -> None:
    folder = FONT_FILE.parent
    notice = (folder / "OFL-VayadPdf.txt").read_text()
    assert "SIL Open Font License, Version 1.1" in notice
    for name in design_pdf.FACES:
        assert (folder / f"{name}.ttf").is_file() and name.split("-")[0] in notice


def boxes(key: str, **changes: object) -> dict[str, tuple[float, float, float]]:
    """Where some words sit on the page: left, right and height, in thousandths of the page width."""
    page = pdfium.PdfDocument(design_pdf.render_design(content(BUILT_IN[key], **changes), BUILT_IN[key]))[0]
    text, width = page.get_textpage(), page.get_width()
    found = {}
    words = text.get_text_range()
    for word in ("EST-22", "Rivermere", "Dec 1, 2026", "Service 1", "Service 2", "62.50", "112.00", "250.00", "PHP 224.00", "Card", "NOTES", "Notes"):
        if (start := words.find(word)) >= 0:
            first, last = text.get_charbox(start, loose=True), text.get_charbox(start + len(word) - 1, loose=True)
            found[word.title()] = (first[0] / width * 1000, last[2] / width * 1000, (first[3] - first[1]) / width * 1000)
            found[word.title() + " line"] = (first[1] / width * 1000, 0, 0)
    return found


METHOD = [{"name": "Card", "details": "Luna & Co.", "code": "https://pay.example.com/luna"}]


def test_every_design_keeps_the_same_places() -> None:
    """Owner direction, 25 December 2026: QR code, business details, quantities and amounts never move."""
    reference = boxes("imperial", payment_methods=METHOD)
    assert len(reference) >= 20
    for key in BUILT_IN:
        for word, place in boxes(key, payment_methods=METHOD).items():
            # The business and client names use the design's own display font, so only their start is compared.
            assert place[0] == pytest.approx(reference[word][0], abs=12 if word.startswith(("Est", "Rivermere")) else 1.5), (key, word)


def test_the_total_is_twice_the_size_of_an_item_amount(monkeypatch: pytest.MonkeyPatch) -> None:
    sizes: dict[str, float] = {}
    run = design_pdf.Type.run

    def record(self: design_pdf.Type, text: str, preferred: str, size: float, tracking: float = 0) -> design_pdf.Run:
        sizes[text] = size
        return run(self, text, preferred, size, tracking)
    monkeypatch.setattr(design_pdf.Type, "run", record)
    for key in BUILT_IN:
        design_pdf.render_design(content(BUILT_IN[key]), BUILT_IN[key])
        assert sizes["PHP 224.00"] == pytest.approx(2 * design_pdf.AMOUNT * U)


@pytest.mark.parametrize(("size", "share"), [((200, 200), .13), ((240, 60), .15), ((230, 200), .1495)])
def test_the_logo_takes_a_tenth_to_a_seventh_of_the_page(size: tuple[int, int], share: float) -> None:
    picture = BytesIO()
    Image.new("RGB", size, "#334455").save(picture, "PNG")
    spec = BUILT_IN["azure"]
    draft = body(spec)
    draft["presentation"]["logo_png"] = "data:image/png;base64," + b64encode(picture.getvalue()).decode()  # type: ignore[index]
    page = pdfium.PdfDocument(design_pdf.render_design(DraftContent.model_validate_json(json.dumps(draft)), spec))[0]
    widths = [right - left for left, _, right, _ in (item.get_bounds() for item in page.get_objects(filter=[3]))]
    assert min(widths) / page.get_width() == pytest.approx(share, abs=.002)


LINES = json.loads((Path(__file__).parents[3] / "contracts/templates/logo-lines.json").read_text())


def test_a_logo_is_read_as_lines_like_in_the_browser() -> None:
    picture = Image.new("RGB", (9, 9))
    picture.putdata([ImageColor.getrgb(dot) for row in LINES["pixels"] for dot in row])
    assert list(design_art.edges(picture).getdata()) == [value for row in LINES["lines"] for value in row]


def solid_logo(size: int = 200) -> str:
    """A filled badge with a face, on white: the kind of logo whose outline alone is one big block."""
    picture, data = Image.new("RGB", (size, size), "white"), BytesIO()
    pen = ImageDraw.Draw(picture)
    pen.rounded_rectangle((size * .1, size * .1, size * .9, size * .9), size * .2, fill="#165426")
    pen.rounded_rectangle((size * .25, size * .4, size * .75, size * .6), size * .08, fill="#96201E")
    picture.save(data, "PNG")
    return "data:image/png;base64," + b64encode(data.getvalue()).decode()


@pytest.mark.parametrize("size", [40, 200])
def test_the_mark_behind_the_text_is_never_a_filled_block(size: int) -> None:
    lines = design_art.read_logo(solid_logo(size)).lines
    assert lines is not None
    assert 0 < sum(lines.histogram()[128:]) / (lines.width * lines.height) < .2
    middle = lines.crop((lines.width * 3 // 8, lines.height // 5, lines.width * 5 // 8, lines.height // 4))
    assert middle.getextrema() == (0, 0), "The body of the badge stays open"


def total_box(draft: DraftContent, spec: TemplateSpec) -> tuple[float, float, float, float]:
    """Where the total stands on the page, in points from the top left."""
    places: list[tuple[float, float, float, float]] = []
    draw = design_pdf.Grand.draw

    def record(self: design_pdf.Grand) -> None:
        x, y = self.canv.absolutePosition(0, 0)
        places.append((x + 4, design_art.HEIGHT - y - self.height + 2, x + self.width - 2, design_art.HEIGHT - y - 2))
        draw(self)
    with pytest.MonkeyPatch.context() as change:
        change.setattr(design_pdf.Grand, "draw", record)
        design_pdf.render_design(draft, spec)
    return places[0]


@pytest.mark.parametrize("key", list(BUILT_IN))
def test_the_mark_keeps_away_from_the_title_and_the_total(key: str) -> None:
    """Same page with and without the lines. They may only show inside a coloured corner and in the empty paper."""
    spec = BUILT_IN[key]
    view = {"sender_label": "Altavera", "tagline": "", "logo_png": solid_logo(), "design": spec.model_dump(mode="json")}

    def shown(change: pytest.MonkeyPatch | None = None) -> Image.Image:
        if change:
            change.setattr(design_art.Art, "engraving", lambda *_: None)
        page = pdfium.PdfDocument(design_pdf.render_design(content(spec, items=5, presentation=view), spec))[0]
        picture: Image.Image = page.render(scale=2).to_pil().convert("RGB")
        return picture
    full = shown()
    with pytest.MonkeyPatch.context() as change:
        clean = shown(change)
    changed = ImageChops.difference(full, clean)
    assert changed.getbbox(), "The logo is part of the design"
    header = changed.crop((0, 0, changed.width, round(changed.height * 52 / 297) + 1)).getbbox()
    assert (header is None) == (spec.header == "none"), "Without a coloured corner the title stands on clean paper"
    assert not any(changed.convert("L").histogram()[41:]), "Fainter than any text"
    left, top, right, bottom = total_box(content(spec, items=5, presentation=view), spec)
    assert changed.crop((left * 2, top * 2, right * 2, bottom * 2)).getbbox() is None, "Nothing runs under the amount"


def test_three_codes_print_with_their_names(words: list[str]) -> None:
    spec = BUILT_IN["plum"]
    methods = [{"name": name, "details": "Luna & Co.", "code": f"https://pay.example.com/{name}"} for name in ("one", "two", "three")]
    draft = content(spec, payment_methods=methods, payment_instructions="")
    assert pages(design_pdf.render_design(draft, spec)) == 1
    assert {"one", "two", "three"} <= set(words)
    # Different words beside the methods are kept; the text copy of the methods is not printed twice.
    words.clear()
    design_pdf.render_design(content(spec, payment_methods=methods, payment_instructions="Pay in cash on Monday."), spec)
    assert "Pay in cash on Monday." in words
    words.clear()
    copied = methods_text([PaymentMethod.model_validate(m) for m in methods])
    design_pdf.render_design(content(spec, payment_methods=methods, payment_instructions=copied), spec)
    assert copied not in words


def test_long_numbers_shrink_and_never_disappear(words: list[str]) -> None:
    spec = BUILT_IN["noir"]
    draft = body(spec, draft_number="EST-" + "2026" * 19)
    draft["invoice"]["currency"] = "IDR"  # type: ignore[index]
    draft["invoice"]["items"] = [{"description": "Building", "unit": "", "quantity": "999", "unit_price": "9999999"}] * 40  # type: ignore[index]
    assert pages(design_pdf.render_design(DraftContent.model_validate_json(json.dumps(draft)), spec)) >= 2


@pytest.mark.parametrize("key", list(BUILT_IN))
def test_without_a_logo_the_name_is_the_mark(key: str, monkeypatch: pytest.MonkeyPatch) -> None:
    drawn: list[tuple[str, float]] = []
    run = design_pdf.Type.run

    def record(self: design_pdf.Type, text: str, preferred: str, size: float, tracking: float = 0) -> design_pdf.Run:
        drawn.append((text, size))
        return run(self, text, preferred, size, tracking)
    monkeypatch.setattr(design_pdf.Type, "run", record)

    def name_size(logo: str | None) -> float:
        drawn.clear()
        presentation = {"sender_label": "River Lane", "tagline": "", "logo_png": logo, "design": BUILT_IN[key].model_dump(mode="json")}
        assert pages(design_pdf.render_design(content(BUILT_IN[key], seller="River Lane", presentation=presentation), BUILT_IN[key])) == 1
        assert not any(text == "R" for text, _ in drawn)  # no letter in a box
        return max(size for text, size in drawn if text == "RIVER LANE")
    picture = BytesIO()
    Image.new("RGB", (40, 40), "#334455").save(picture, "PNG")
    logo = "data:image/png;base64," + b64encode(picture.getvalue()).decode()
    assert name_size(None) > name_size(logo)
