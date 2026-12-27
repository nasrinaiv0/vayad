"""The look of an invoice email: its design's colors, the logo and the codes, always readable and always inside the message."""
import json
import re
from base64 import b64decode, b64encode
from datetime import date
from html.parser import HTMLParser
from io import BytesIO
from pathlib import Path
from typing import Any

import pytest
from PIL import Image, ImageDraw
from PIL.PngImagePlugin import PngInfo

from services.api.designs import BUILT_IN, contrast
from services.api.draft_snapshots import PNG_PREFIX, DraftContent
from services.api.follow_up_email import compose_reminder
from services.api.invoice_summary import summarize
from services.api.mail_look import (
    LOGO,
    LOGO_LIMIT,
    LONG_LOGO,
    STANDARD,
    code_picture,
    logo_picture,
    look_of,
)
from services.api.mailbox_send import GRAPH_LIMIT, OutgoingMail
from services.api.payment_methods import qr_code
from services.api.tests.test_invoice_summary import BUSINESS, WAYS, saved

SAMPLE = PNG_PREFIX + b64encode((Path(__file__).parents[3] / "apps/web/tests/fixtures/fictional-logo.png").read_bytes()).decode()


def png(picture: Image.Image, **options: Any) -> str:
    output = BytesIO()
    picture.save(output, "PNG", **options)
    return PNG_PREFIX + b64encode(output.getvalue()).decode()


def view(design: str | None = None, logo: str | None = SAMPLE, **palette: str) -> dict[str, Any]:
    spec = BUILT_IN[design].model_dump(mode="json") if design else None
    if spec:
        spec["palette"] |= palette
    return {"presentation": {**({"logo_png": logo} if logo else {}), **({"design": spec} if spec else {})}}


def content(design: str | None = None, logo: str | None = SAMPLE, **palette: str) -> DraftContent:
    return saved(**view(design, logo, **palette)).content


def reminder(**changes: Any) -> OutgoingMail:
    return compose_reminder(business=BUSINESS, address="a@example.test", to="b@example.test", subject="Invoice", message_id="<1@example.test>",
                            label="INV-0103", amount="PHP 1.00", due_date=date(2027, 1, 26), words="Hi Dirk", link="https://vayad.example/#pay-date/x",
                            summary=summarize(saved(**changes)))


class Painted(HTMLParser):
    """Each piece of text with its color and the ground under it."""
    def __init__(self, html: str) -> None:
        super().__init__()
        self.stack: list[tuple[str, str, str]] = [("", "", "")]
        self.seen: set[tuple[str, str]] = set()
        self.feed(html)

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag in ("meta", "br", "img"):
            return
        style = dict(attrs).get("style") or ""
        color, ground = (re.search(rf"(?:^|;){name}:(#[0-9A-F]{{6}})", style) for name in ("color", "background"))
        _, ink, under = self.stack[-1]
        self.stack.append((tag, color[1] if color else ink, ground[1] if ground else under))

    def handle_endtag(self, tag: str) -> None:
        while self.stack.pop()[0] != tag:
            pass

    def handle_data(self, data: str) -> None:
        tag, ink, ground = self.stack[-1]
        if data.strip() and tag not in ("title", "style"):
            self.seen.add((ink, ground))


@pytest.mark.parametrize("design", [*BUILT_IN, None])
@pytest.mark.parametrize("palette", [{}, {"primary": "#F4E9A8", "metal": "#FFF7D0"}, {"primary": "#7A7A7A", "metal": "#808080", "metal_light": "#777777"},
                                     {"ink": "#FFF7D0"}, {"ink": "#F5F5F5", "paper": "#101820"},
                                     # Ink that only just reads on its paper: nothing may be laid closer to it.
                                     {"ink": "#66363D", "paper": "#79C08D"}, {"ink": "#C0C6C7", "paper": "#443BC2"}])
def test_every_text_reads_on_its_own_ground(design: str | None, palette: dict[str, str]) -> None:
    # A person or an AI may choose any color, so the rule is checked on the finished message.
    if design is None and palette:
        return
    seen = Painted(reminder(payment_methods=WAYS, **view(design, **palette)).html).seen
    assert len(seen) > 1
    for ink, ground in seen:
        assert contrast(ink, ground) >= 4.5, (ink, ground)


def test_the_message_wears_the_design_of_the_invoice() -> None:
    for name, spec in BUILT_IN.items():
        html = reminder(**view(name)).html
        assert spec.palette.primary in html and spec.palette.paper in html, name
    assert "#123456" in reminder(**view("imperial", primary="#123456")).html, "the person's own color"
    assert look_of(content()) == STANDARD and STANDARD.fill == "#174A8B", "the color of the Standard invoice's PDF"
    violet = saved(presentation={"catalog_template": {"id": "VAY-002", "orientation": "portrait"}}).content
    assert look_of(violet).fill == "#54319B"


def test_the_logo_tops_the_message_as_an_inline_picture() -> None:
    mail = reminder(**view("emerald"))
    [logo] = mail.attachments
    assert logo["content_id"] == "logo" and logo["content_type"] == "image/png"
    assert mail.html.index('src="cid:logo"') < mail.html.index(BUSINESS, mail.html.index("<table")) < mail.html.index("Hi Dirk")
    # Both ways of sending keep it inside the message.
    assert b"Content-ID: <logo>" in mail.mime(b"1" * 32) and b"Content-Disposition: inline" in mail.mime(b"1" * 32)
    assert json.loads(mail.graph())["message"]["attachments"][0]["isInline"] is True


def test_without_a_logo_the_name_is_the_mark() -> None:
    def size(logo: str | None) -> int:
        head = summarize(saved(**view("emerald", logo))).head
        return int(re.findall(r"font-size:(\d+)px", head)[-1])
    assert reminder(**view("emerald", None)).attachments == [] and "<img" not in reminder(**view("emerald", None)).html
    assert size(None) > size(SAMPLE)


def test_a_logo_with_nothing_to_see_leaves_the_name_as_the_mark() -> None:
    empty = view("emerald", png(Image.new("RGBA", (64, 64), (0, 0, 0, 0))))
    assert reminder(**empty).attachments == [] and "<img" not in reminder(**empty).html
    assert summarize(saved(**empty)).head == summarize(saved(**view("emerald", None))).head


@pytest.mark.parametrize(("size", "shown"), [((200, 200), LOGO), ((60, 180), LOGO), ((256, 60), LONG_LOGO), ((20, 20), LOGO)])
def test_the_logo_takes_a_tenth_to_a_seventh_of_the_message(size: tuple[int, int], shown: int) -> None:
    draft = content("imperial", png(Image.new("RGBA", size, "#C02040")))
    logo = logo_picture(draft, look_of(draft))
    assert logo is not None and logo.width == shown and .10 <= logo.width / 600 <= .15 and logo.height <= LOGO
    with Image.open(BytesIO(logo.data)) as picture:
        assert picture.size == (2 * logo.width, 2 * logo.height)


def test_a_logo_is_drawn_anew_small_and_without_what_was_hidden_in_it() -> None:
    noise = Image.effect_noise((256, 256), 100)
    hidden = PngInfo()
    hidden.add_text("Location", "somewhere private")
    draft = content("imperial", png(Image.merge("RGB", (noise, noise.rotate(90), noise.rotate(180))), pnginfo=hidden))
    logo = logo_picture(draft, look_of(draft))
    assert logo is not None and logo.data.startswith(b"\x89PNG") and len(logo.data) <= LOGO_LIMIT
    assert b"private" not in logo.data and b"tEXt" not in logo.data


def test_a_logo_brings_the_ground_it_reads_on() -> None:
    def corner(design: str, logo: str) -> object:
        draft = content(design, logo)
        made = logo_picture(draft, look_of(draft))
        assert made is not None
        with Image.open(BytesIO(made.data)) as picture:
            return picture.convert("RGB").getpixel((0, 0))
    light = Image.new("RGBA", (100, 100), (0, 0, 0, 0))
    ImageDraw.Draw(light).ellipse((20, 20, 80, 80), fill="white")
    assert corner("emerald", SAMPLE) == (0xFB, 0xF9, 0xF3)  # the paper
    assert corner("emerald", png(light)) == corner("emerald", png(light)) == (0x0F, 0x3D, 0x2E)  # white would vanish on paper


@pytest.mark.parametrize("bad", ["", "https://example.test/logo.png", PNG_PREFIX + "????", PNG_PREFIX + b64encode(b"<svg onload=x>").decode(),
                                 PNG_PREFIX + b64encode(b"GIF89a" + b"0" * 40).decode(), SAMPLE[:200], png(Image.new("1", (3000, 10)))])
def test_only_a_small_picture_becomes_a_logo(bad: str) -> None:
    draft = content("emerald")
    assert draft.presentation is not None
    # A saved invoice can't hold these, so this one skips the check on the way in.
    broken = draft.model_copy(update={"presentation": draft.presentation.model_copy(update={"logo_png": bad})})
    assert logo_picture(broken, look_of(broken)) is None


def test_each_code_is_the_one_on_the_pdf_with_room_to_scan() -> None:
    mail = reminder(payment_methods=WAYS)
    assert [file["content_id"] for file in mail.attachments] == ["pay-1", "pay-3"]
    code = "upi://pay?pa=nasrinai@example"
    rows = qr_code(code).matrix
    with Image.open(BytesIO(b64decode(mail.attachments[1]["content"]))) as opened:
        picture = opened.convert("L")
    cell = picture.width // (len(rows) + 8)
    read = [[picture.getpixel(((x + 4) * cell + cell // 2, (y + 4) * cell + cell // 2)) == 0 for x in range(len(rows))] for y in range(len(rows))]
    assert read == [[bool(dark) for dark in row] for row in rows]
    assert picture.crop((0, 0, picture.width, 4 * cell)).getextrema() == (255, 255), "a white edge, for dark mail apps"
    longest = code_picture("https://pay.example/" + "a" * 280, 1)
    assert longest.width >= 2 * (len(qr_code("https://pay.example/" + "a" * 280).matrix) + 8)


def test_a_full_message_stays_small() -> None:
    items = [{"description": f"{number} " + "Long description " * 11, "quantity": "999999.999", "unit": "hour", "unit_price": "9999.99",
              "discount_percent": "12.5", "tax_percent": "12.5"} for number in range(1, 51)]
    ways = [{"name": "W" * 40, "details": "d" * 160, "code": "https://pay.example/" + "a" * 280}] * 3
    noise = Image.effect_noise((256, 256), 100)
    mail = reminder(items=items, payment_methods=ways, **view("emerald", png(noise)))
    assert len(mail.attachments) == 4
    # Gmail cuts a message off at 102 KB of HTML. Outlook refuses a request over about 4 MB.
    assert len(mail.html.encode()) < 80_000 and len(mail.graph()) < 300_000 < GRAPH_LIMIT and len(mail.mime(b"1" * 32)) < 300_000


def test_the_message_is_built_for_reading_aloud_and_for_the_list() -> None:
    html = reminder(payment_methods=WAYS, **view("emerald")).html
    assert '<html lang="en" dir="ltr">' in html
    hidden = html.split("<body", 1)[1].split("<div", 2)[1]
    assert "display:none" in hidden and "PHP 52,501.50 due Jan 26, 2027. Invoice INV-0103" in hidden
    assert all('alt="' in tag and 'alt=""' not in tag for tag in re.findall(r"<img[^>]*>", html))
    tables = re.findall(r"<table[^>]*>", html)
    assert [tag for tag in tables if 'role="presentation"' not in tag] == [tag for tag in tables if "tabular-nums" in tag] and html.count('scope="col"') == 2


def test_choosing_a_date_is_the_one_filled_button_and_every_button_is_large() -> None:
    look = STANDARD
    html = reminder(payment_methods=WAYS).html
    links = re.findall(r'<a [^>]*style="([^"]*)"', html)
    assert [f"background:{look.fill}" in style for style in links] == [True, False]
    for style in links:
        room, line = (int(re.findall(rf"{name}:(\d+)px", style)[0]) for name in ("padding", "line-height"))
        assert "display:block" in style and 2 * room + line >= 44
    assert html.index("Choose when to pay") < html.index("How to pay")


def test_a_long_total_is_twice_an_item_again_where_the_window_is_wide() -> None:
    # A phone has no room for it. A wide window has, and the style block says so; without the block the smaller size stays.
    items = [{"description": "Tower", "quantity": "999", "unit_price": "999999999.99"}]
    html = reminder(invoice={"currency": "PHP", "issue_date": "2026-12-27", "due_date": "2027-01-26", "items": items}).html
    assert re.search(r'<div class="t" style="[^"]*font-size:18px[^"]*">PHP 998,999,999,990.01<', html)
    assert "@media(min-width:600px){" in html and ".t{font-size:30px!important;line-height:36px!important}" in html
    assert 'class="t"' not in reminder().html, "a short total is large everywhere"
