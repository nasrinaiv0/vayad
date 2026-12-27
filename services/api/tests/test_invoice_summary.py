"""The invoice inside an email: stored amounts, every item, how to pay, and nothing a mail app could run."""
from decimal import Decimal
from html.parser import HTMLParser
from typing import Any

import pytest

from services.api import invoice_summary
from services.api.designs import BUILT_IN
from services.api.draft_snapshots import DraftContent, DraftSnapshot, create_snapshot
from services.api.invoice_summary import INK, Owed, accent_of, pay_link, payment_ways, summarize
from services.api.payment_methods import PaymentMethod

BUSINESS, CLIENT = "NasrinAI Software Development", "Dirk"
WAYS = [{"name": "PayPal", "details": "pay@nasrinai.example", "code": "https://paypal.example/nasrinai/250"},
        {"name": "Bank transfer", "details": "Example Bank\nAccount 0000 1111 22"},
        {"name": "GCash", "details": "", "code": "upi://pay?pa=nasrinai@example"}]


def saved(currency: str = "PHP", items: list[dict[str, Any]] | None = None, **changes: Any) -> DraftSnapshot:
    lines = items or [{"description": "Website design", "quantity": "1", "unit_price": "45000"},
                      {"description": "Monthly care plan", "quantity": "3", "unit": "month", "unit_price": "2500.50"}]
    content: dict[str, Any] = {
        "client_name": CLIENT, "payment_terms_days": 30, "draft_number": "INV-0103", "sender": {"name": BUSINESS},
        "invoice": {"currency": currency, "items": lines, "issue_date": "2026-12-27", "due_date": "2027-01-26"}} | changes
    return create_snapshot(DraftContent.model_validate(content))


class Page(HTMLParser):
    """Every tag, address and style a mail app would get."""
    def __init__(self, html: str) -> None:
        super().__init__()
        self.tags: set[str] = set()
        self.links: list[str] = []
        self.styles: list[str] = []
        self.attributes: set[str] = set()
        self.words: list[str] = []
        self.feed(html)

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        self.tags.add(tag)
        for name, value in attrs:
            self.attributes.add(name)
            if name == "href":
                self.links.append(value or "")
            if name == "style":
                self.styles.append(value or "")

    def handle_data(self, data: str) -> None:
        self.words.append(data)


def test_the_summary_shows_every_item_and_the_stored_total() -> None:
    snapshot = saved(payment_methods=WAYS)
    html, text = summarize(snapshot)
    assert snapshot.totals.total == "52501.50"
    for part in (html, text):
        for said in (BUSINESS, "Invoice INV-0103", CLIENT, "Dec 27, 2026", "Jan 26, 2027", "Website design", "Monthly care plan",
                     "1 × 45,000.00", "3 × 2,500.50, per month", "45,000.00", "7,501.50", "PHP 52,501.50", "Total due", "How to pay",
                     "PayPal", "pay@nasrinai.example", "Bank transfer", "Account 0000 1111 22", "Pay with PayPal", "GCash"):
            assert said in part, said
        assert "Discount" not in part and "Tax" not in part and "Paid" not in part and "Balance" not in part
        assert "more line" not in part
    assert "Subtotal: PHP 52,501.50" in text and "Pay with PayPal: https://paypal.example/nasrinai/250" in text
    assert "The code to scan for GCash is on the PDF of the invoice." in text and "upi://" not in html + text


def test_only_tables_and_inline_styles_reach_the_mail_app() -> None:
    page = Page(summarize(saved(payment_methods=WAYS, presentation={"design": BUILT_IN["emerald"].model_dump()})).html)
    assert page.tags <= {"table", "tr", "td", "div", "span", "a", "br"}
    assert page.attributes <= {"role", "width", "cellpadding", "cellspacing", "border", "style", "dir", "align", "href", "rel", "colspan"}
    assert page.links == ["https://paypal.example/nasrinai/250"]
    joined = " ".join(page.styles)
    for banned in ("url(", "gradient", "shadow", "@import", "expression", "position", "javascript"):
        assert banned not in joined
    # The total due stands about twice as large as an item's amount.
    assert "font-size:30px" in joined and "font-size:15px" in joined


def test_the_design_gives_its_own_color_and_standard_gets_ink() -> None:
    emerald = BUILT_IN["emerald"]
    designed = saved(presentation={"design": emerald.model_dump()})
    assert accent_of(designed.content) == emerald.palette.primary.upper() != INK
    assert f"border-bottom:2px solid {emerald.palette.primary.upper()}" in summarize(designed).html
    assert accent_of(saved().content) == INK
    assert accent_of(saved(presentation={"catalog_template": {"id": "VAY-001", "orientation": "portrait"}}).content) == INK
    assert accent_of(saved(presentation={"catalog_template": {"id": "VAY-002", "orientation": "portrait"}}).content) == "#54319B"
    pale = emerald.model_copy(update={"palette": emerald.palette.model_copy(update={"primary": "#F4E9A8", "ink": "#FFF7D0"})})
    assert accent_of(saved(presentation={"design": pale.model_dump()}).content) == INK


@pytest.mark.parametrize("code", [
    "http://paypal.example/pay", "https://owner:secret@paypal.example/pay", "https://paypal.example@evil.example/pay",
    "https://evil.example\\.paypal.example/pay", "https://203.0.113.9/pay", "https://localhost/pay", "https://paypal.example:8443/pay",
    "javascript:alert(1)", "https://paypal.example/pay page", "upi://pay?pa=a@b", "", None])
def test_a_link_that_is_not_plainly_safe_gets_no_button(code: str | None) -> None:
    assert pay_link(code) is None


def test_a_refused_link_is_never_an_address_in_the_message() -> None:
    # A saved invoice can't hold such a code, so this one skips the check on the way in.
    bad = PaymentMethod.model_construct(name="Wallet", details="", code="https://owner:secret@paypal.example/pay")
    draft = saved().content.model_copy(update={"payment_methods": [bad]})
    ways = payment_ways(draft)
    assert ways is not None and "href" not in ways.html and "secret" not in ways.html + ways.text
    assert "The code to scan for Wallet is on the PDF of the invoice." in ways.text


def test_the_client_sees_where_a_button_leads() -> None:
    assert pay_link("https://www.PayPal.example/nasrinai?amount=1&x=2") == ("https://www.PayPal.example/nasrinai?amount=1&x=2", "paypal.example")
    ways = payment_ways(saved(payment_methods=[{"name": "Pay <b>now</b>", "details": "", "code": "https://pay.example/a?b=1&c=\"2\""}]).content)
    assert ways is not None
    assert 'href="https://pay.example/a?b=1&amp;c=&quot;2&quot;"' in ways.html and "Opens pay.example" in ways.html
    assert "Pay with Pay &lt;b&gt;now&lt;/b&gt;" in ways.html and "<b>" not in ways.html


def test_everything_a_person_typed_is_escaped() -> None:
    nasty = '<script>alert("x")</script><img src=x onerror=1>'
    snapshot = saved(items=[{"description": nasty, "quantity": "1", "unit": "<u>", "unit_price": "10"}], client_name=nasty[:40],
                     sender={"name": nasty}, document_title="<i>Bill</i>", draft_number="<b>7</b>",
                     payment_methods=[{"name": nasty[:40], "details": nasty}])
    html = summarize(snapshot).html
    page = Page(html)
    assert page.tags <= {"table", "tr", "td", "div", "span", "a", "br"} and "onerror" not in page.attributes
    assert "&lt;script&gt;" in html and "<script" not in html and "<img" not in html and "<i>" not in html and "<u>" not in html


def test_a_right_to_left_name_keeps_its_direction() -> None:
    snapshot = saved(sender={"name": "شركة نسرين للبرمجيات"}, client_name="ديرك",
                     items=[{"description": "تصميم الموقع", "quantity": "2", "unit_price": "100"}],
                     payment_methods=[{"name": "تحويل بنكي", "details": "بنك المثال", "code": "https://pay.example/ar"}])
    html, text = summarize(snapshot)
    for said in ("شركة نسرين للبرمجيات", "ديرك", "تصميم الموقع", "تحويل بنكي", "بنك المثال"):
        assert 'dir="auto"' in html.split(said)[0].rsplit("<", 1)[1] and said in text, said
    assert "PHP 200.00" in html


@pytest.mark.parametrize(("currency", "price", "line", "total"), [
    ("JPY", "1500", "3 × 1,500", "JPY 4,500"), ("KWD", "12.345", "3 × 12.345", "KWD 37.035"), ("PHP", "0.05", "3 × 0.05", "PHP 0.15")])
def test_amounts_keep_the_digits_of_their_currency(currency: str, price: str, line: str, total: str) -> None:
    html, text = summarize(saved(currency, [{"description": "Work", "quantity": "3", "unit_price": price}]))
    for part in (html, text):
        assert line in part and total in part
    assert f"Total due: {total}" in text and total + "." not in text


def test_discount_and_tax_stand_above_the_total() -> None:
    snapshot = saved(items=[{"description": "Design", "quantity": "2", "unit_price": "1000", "discount_percent": "10", "tax_percent": "12"},
                            {"description": "Hosting", "quantity": "1", "unit_price": "500", "discount_amount": "50"}])
    totals = snapshot.totals
    assert (totals.subtotal, totals.discount_total, totals.tax_total, totals.total) == ("2500.00", "250.00", "216.00", "2466.00")
    html, text = summarize(snapshot)
    assert "Subtotal: PHP 2,500.00\nDiscount: -PHP 250.00\nTax: PHP 216.00\nTotal due: PHP 2,466.00" in text
    for said in ("-PHP 250.00", "PHP 216.00", "PHP 2,466.00", "10% discount, 12% tax added", "Fixed discount 50.00", "2,016.00", "450.00"):
        assert said in html, said
    included = summarize(saved(items=[{"description": "Design", "quantity": "1", "unit_price": "112", "tax_percent": "12", "tax_inclusive": True}])).text
    assert "Subtotal before tax: PHP 100.00\nTax (included where marked): PHP 12.00\nTotal due: PHP 112.00" in included


def test_a_part_payment_shows_what_is_left() -> None:
    html, text = summarize(saved(), Owed(Decimal("20000.0000"), Decimal("32501.5000")))
    assert "Total: PHP 52,501.50\nPaid: -PHP 20,000.00\nBalance due: PHP 32,501.50" in text and "Total due" not in text
    assert "Balance due" in html and "-PHP 20,000.00" in html and "Total due" not in html
    # The large figure is what is left to pay.
    assert html.index("font-size:30px") < html.index("PHP 32,501.50") and html.rindex("PHP 52,501.50") < html.index("font-size:30px")
    assert "Paid" not in summarize(saved(), Owed(Decimal(0), Decimal("52501.50"))).text


def test_fifty_long_lines_stay_a_small_message() -> None:
    items = [{"description": f"{number} " + "Long description " * 11, "quantity": "999999.999", "unit": "hour", "unit_price": "9999.99",
              "discount_percent": "12.5", "tax_percent": "12.5"} for number in range(1, 51)]
    html, text = summarize(saved(items=items, payment_methods=[{"name": "W" * 40, "details": "d" * 160, "code": "https://pay.example/" + "a" * 250}] * 3))
    assert all(f"{number} Long description" in html for number in (1, 50))
    # Gmail cuts a message off at 102 KB; mailboxes refuse one at about 4 MB.
    assert len(html.encode()) < 60_000 and len(text.encode()) < 30_000


def test_lines_beyond_the_limit_are_counted_not_shown(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(invoice_summary, "SHOWN_ITEMS", 1)
    html, text = summarize(saved())
    for part in (html, text):
        assert "Website design" in part and "Monthly care plan" not in part and "1 more line on the invoice." in part and "PHP 52,501.50" in part


def test_a_very_large_amount_stays_on_one_line_of_a_phone() -> None:
    html = summarize(saved(items=[{"description": "Tower", "quantity": "999", "unit_price": "999999999.99"}])).html
    assert "PHP 998,999,999,990.01" in html and "font-size:18px" in html and "font-size:30px" not in html


def test_payment_words_without_saved_ways_still_get_a_button() -> None:
    ways = payment_ways(saved(payment_instructions="Pay at https://pay.example/nasrinai, or in cash.").content)
    assert ways is not None and 'href="https://pay.example/nasrinai"' in ways.html and "Pay with this link" in ways.html
    assert "Pay at https://pay.example/nasrinai, or in cash." in ways.text
    assert payment_ways(saved().content) is None and "How to pay" not in summarize(saved()).html
