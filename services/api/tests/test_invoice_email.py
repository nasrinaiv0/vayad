"""Emailing a draft: one confirmed message, the same PDF as a download, and truthful results."""
import base64
import json
import logging
import re
from html.parser import HTMLParser
from io import BytesIO
from types import SimpleNamespace
from typing import Any

import psycopg
import pypdfium2 as pdfium  # type: ignore[import-untyped]
import pytest
from fastapi.testclient import TestClient
from PIL import Image, ImageChops, ImageStat

from services.api import invoice_email, main
from services.api.auth import VerifiedPrincipal, checked_identity, require_subscription
from services.api.designs import BUILT_IN
from services.api.invoice_email import (
    PREVIEW_PATH,
    SEND_PATH,
    UNAVAILABLE,
    UNCONFIRMED,
    email_settings,
)
from services.api.tests.mailbox_fixtures import SESSION, SUBJECT, Tables
from services.api.tests.test_design_pdf import body as invoice
from services.api.tests.test_design_pdf import content, solid_logo

ENV = {"VAYAD_INVOICE_EMAIL_ENABLED": "1", "VAYAD_RESEND_API_KEY": "re_test_key_0000",
       "VAYAD_INVOICE_EMAIL_FROM": "invoices@example.test",
       "VAYAD_MAILBOX_DATABASE_URL": "postgresql://vayad_mailbox_login.abcdefghijklmnopqrst:x@db.fixture.example/fixtures"}
SPEC = BUILT_IN["emerald"]


def person(**changes: object) -> VerifiedPrincipal:
    values: dict[str, object] = {"subject": SUBJECT, "workspace": f"personal:{SUBJECT}", "premium": True, "email": "owner@example.test",
                                 "session_id": SESSION, "assurance": "aal1"}
    return VerifiedPrincipal(**(values | changes))  # type: ignore[arg-type]


class Mail:
    def __init__(self) -> None:
        self.sent: list[SimpleNamespace] = []
        self.answer: tuple[int, bytes] | Exception = (200, b'{"id":"4ef9a417-02e9-4d39-ad75-9611e0fcc33c"}')
        self.user: VerifiedPrincipal | None = person()
        self.tables = Tables()

    def __call__(self, body: bytes, headers: dict[str, str]) -> tuple[int, bytes]:
        assert self.tables.open == 0, "no database connection is held while the service answers"
        self.sent.append(SimpleNamespace(raw=body, headers=headers, mail=json.loads(body)))
        if isinstance(self.answer, Exception):
            raise self.answer
        return self.answer

    def post(self, path: str = SEND_PATH, draft: dict[str, object] | None = None, **changes: object) -> tuple[int, dict[str, object]]:
        content: dict[str, object] = {"draft": draft or invoice(SPEC)}
        if path == SEND_PATH:
            content |= {"to": "client@example.test", "message": "Hello,\nHere is the invoice.",
                        "send_id": "93000000-0000-4000-8000-000000000001"} | changes
        response = TestClient(main.app, base_url="https://localhost").post(path, json=content)
        return response.status_code, response.json()


@pytest.fixture
def mail(monkeypatch: pytest.MonkeyPatch) -> object:
    state = Mail()
    for name, value in ENV.items():
        monkeypatch.setenv(name, value)
    monkeypatch.setattr(invoice_email, "transport", state)
    monkeypatch.setattr(psycopg, "connect", state.tables.connect)
    main.app.dependency_overrides[checked_identity] = lambda: state.user
    yield state
    main.app.dependency_overrides.pop(checked_identity, None)


def test_the_client_gets_an_html_message_with_the_draft_attached_as_a_pdf(mail: Mail) -> None:
    status, reply = mail.post()
    assert (status, reply) == (200, {"status": "accepted", "to": "client@example.test"})
    [sent] = mail.sent
    message = sent.mail
    assert message["from"] == '"Altavera Studio via Vayad" <invoices@example.test>'
    assert message["to"] == ["client@example.test"] and message["reply_to"] == "owner@example.test"
    assert message["subject"] == "Invoice INV-22 from Altavera Studio"
    pdf = message["attachments"][0]
    assert pdf["filename"] == "invoice-INV-22.pdf" and pdf["content_type"] == "application/pdf"
    data = base64.b64decode(pdf["content"], validate=True)
    assert data.startswith(b"%PDF-") and data.rstrip().endswith(b"%%EOF")
    # 2 lines of 2 x 62.50, less 20%, plus 12%: worked out by the server, in both versions of the message.
    for version in (message["html"], message["text"]):
        assert "PHP 224.00" in version and "Here is the invoice." in version
        assert not re.search("estimate|draft|not a tax invoice", version, re.IGNORECASE)
    assert sent.headers["Authorization"] == "Bearer re_test_key_0000"


def pages(message: dict[str, Any]) -> list[bytes]:
    """The invoice pages shown inside the message, in order."""
    return [base64.b64decode(file["content"]) for file in message["attachments"] if file.get("content_id", "").startswith("page-")]


@pytest.mark.parametrize("name", ["emerald", "imperial"])
def test_the_email_shows_the_invoice_exactly_as_the_attached_pdf(mail: Mail, name: str) -> None:
    mail.post(draft=invoice(BUILT_IN[name], items=30))
    message = mail.sent[0].mail
    shown = pages(message)
    document = pdfium.PdfDocument(base64.b64decode(message["attachments"][0]["content"]))
    assert len(shown) == len(document) > 1
    for number, data in enumerate(shown):
        picture = Image.open(BytesIO(data)).convert("RGB")
        page = document[number].render(scale=picture.width / document[number].get_width()).to_pil().convert("RGB").resize(picture.size)
        assert max(ImageStat.Stat(ImageChops.difference(picture, page)).mean) < 1.5
        assert f'src="cid:page-{number + 1}"' in message["html"]


def test_the_message_adds_no_second_layout_of_the_invoice(mail: Mail) -> None:
    mail.post()
    words = Tags()
    words.feed(mail.sent[0].mail["html"])
    assert "Service 1" not in " ".join(words.text) and "Subtotal" not in " ".join(words.text)
    [alt] = [attributes["alt"] for tag, attributes in words.seen if tag == "img"]
    assert alt and "PHP 224.00" in alt and "Altavera Studio" in alt  # read aloud, or shown when pictures are off
    assert "Service 1" in mail.sent[0].mail["text"]


def test_each_payment_link_is_a_button_under_the_pages(mail: Mail) -> None:
    ways = [{"name": "PayPal", "details": "pay@example.test", "code": "https://paypal.example/altavera"},
            {"name": "Bank <transfer>", "details": "Example Bank 0000 1111"}, {"name": "GCash", "details": "", "code": "upi://pay?pa=altavera@example"}]
    mail.post(draft=invoice(SPEC, payment_methods=ways))
    message = mail.sent[0].mail
    html, text = message["html"], message["text"]
    assert html.index("cid:page-1") < html.index("How to pay") < html.index("Sent by Altavera Studio")
    assert html.count("<a ") == 1 and 'href="https://paypal.example/altavera"' in html and "Opens paypal.example" in html
    assert "Pay with PayPal" in html and "Bank &lt;transfer&gt;" in html and "<transfer>" not in html and "upi://" not in html + text
    assert "Scan with your phone" in html and "The code to scan for GCash is on the attached PDF." in text
    assert [file["content_id"] for file in message["attachments"][1:]] == ["page-1", "pay-1", "pay-3"]
    assert "How to pay\nPayPal:\npay@example.test\nPay with PayPal: https://paypal.example/altavera" in text


def test_the_logo_tops_the_first_email_too(mail: Mail) -> None:
    draft = invoice(SPEC)
    draft["presentation"]["logo_png"] = solid_logo()  # type: ignore[index]
    mail.post(draft=draft)
    message = mail.sent[0].mail
    assert message["html"].index('src="cid:logo"') < message["html"].index("Here is the invoice.") < message["html"].index("cid:page-1")
    [logo] = [file for file in message["attachments"] if file.get("content_id") == "logo"]
    assert logo["content_type"] == "image/png" and base64.b64decode(logo["content"]).startswith(b"\x89PNG")


def test_the_preview_is_the_same_picture_the_client_gets(mail: Mail) -> None:
    shown = mail.post(PREVIEW_PATH)[1]["pages"]
    mail.post()
    assert [base64.b64decode(page.partition(",")[2]) for page in shown] == pages(mail.sent[0].mail)  # type: ignore[attr-defined]


def test_a_very_long_invoice_shows_its_first_pages_and_says_where_the_rest_is(mail: Mail, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(invoice_email, "SHOWN_PAGES", 1)
    mail.post(draft=invoice(SPEC, items=50))
    message = mail.sent[0].mail
    assert len(pages(message)) == 1 and "more pages in the attached PDF" in message["html"]


def test_a_retry_is_byte_for_byte_the_same_and_any_change_is_a_new_message(mail: Mail) -> None:
    accepted, mail.answer = mail.answer, TimeoutError()
    assert mail.post()[0] == 502
    mail.answer = accepted
    assert mail.post()[0] == mail.post()[0] == 200  # the third is known to be sent, so the service isn't asked again
    first, second = mail.sent
    assert first.raw == second.raw and first.headers["Idempotency-Key"] == second.headers["Idempotency-Key"]
    assert len(first.headers["Idempotency-Key"]) <= 256
    for change in ({"to": "other@example.test"}, {"message": "Changed"}, {"send_id": "93000000-0000-4000-8000-000000000002"},
                   {"draft": invoice(SPEC, items=3)}):
        mail.post(**change)
    assert len({sent.headers["Idempotency-Key"] for sent in mail.sent}) == 5


def test_a_days_limit_stops_the_email_before_the_service_is_asked(mail: Mail) -> None:
    for over, words in (("emails", "50 emails"), ("people", "20 different people")):
        mail.tables.over = over
        status, reply = mail.post()
        assert status == 429 and words in str(reply["detail"]) and "Nothing was sent" in str(reply["detail"])
    assert mail.sent == [] and mail.tables.claims == {}


def test_the_count_knows_a_person_again_but_not_their_address(mail: Mail) -> None:
    mail.post()
    mail.post(to="Client@Example.test", message="Another")
    mail.post(to="other@example.test")
    (one, by_vayad), (again, _), (other, _) = mail.tables.recipients
    assert by_vayad and one == again != other and len(one) == 32


@pytest.mark.parametrize(("answer", "expected", "kept"), [
    ((422, b'{"name":"invalid_parameter"}'), 422, False), ((429, b'{"name":"daily_quota_exceeded"}'), 429, False),
    ((409, b'{"name":"concurrent_idempotent_requests"}'), 409, True), ((500, b"{}"), 502, True), (TimeoutError(), 502, True)])
def test_only_an_email_that_was_certainly_not_sent_gives_its_place_back(
    mail: Mail, answer: tuple[int, bytes] | Exception, expected: int, kept: bool,
) -> None:
    mail.answer = answer
    assert mail.post()[0] == expected and bool(mail.tables.claims) is kept


def test_a_refused_retry_does_not_forget_an_email_that_may_have_gone_out(mail: Mail) -> None:
    mail.answer = TimeoutError()
    mail.post()
    mail.answer = (429, b'{"name":"rate_limit_exceeded"}')
    assert mail.post()[0] == 429 and list(mail.tables.claims.values()) == [False]


@pytest.mark.parametrize(("failure", "expected", "words"), [
    (psycopg.OperationalError("db.fixture.example"), 503, UNAVAILABLE),
    (psycopg.errors.InsufficientPrivilege("x"), 403, "Sign in again to send this email. Nothing was sent.")])
def test_nothing_is_sent_when_the_count_cannot_be_read(mail: Mail, failure: Exception, expected: int, words: str) -> None:
    mail.tables.failure = failure
    assert mail.post() == (expected, {"detail": words}) and mail.sent == []


def test_the_pdf_layouts_without_a_premium_design_are_repeatable_too(mail: Mail) -> None:
    draft = invoice(SPEC, presentation={"sender_label": "Altavera Studio", "catalog_template": {"id": "VAY-090", "orientation": "landscape"}})
    mail.answer = TimeoutError()
    assert mail.post(draft=draft)[0] == mail.post(draft=draft)[0] == 502
    assert mail.sent[0].raw == mail.sent[1].raw


class Tags(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.seen: list[tuple[str, dict[str, str | None]]] = []
        self.text: list[str] = []

    def handle_data(self, data: str) -> None:
        self.text.append(data)

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        self.seen.append((tag, dict(attrs)))


def test_what_people_type_stays_text_and_the_message_loads_nothing(mail: Mail) -> None:
    attack = '<img src="https://evil.example.test/x.png" onerror="a()"><script>x</script>'
    draft = invoice(SPEC, seller="A & B <i>Studio</i>", draft_number='"><a href=x>1')
    draft["invoice"]["items"][0]["description"] = attack  # type: ignore[index]
    assert mail.post(draft=draft, message=attack)[0] == 200
    html = mail.sent[0].mail["html"]
    tags = Tags()
    tags.feed(html)
    assert [attributes["src"] for tag, attributes in tags.seen if tag == "img"] == ["cid:page-1"]
    assert not {tag for tag, _ in tags.seen} & {"script", "a", "i", "link", "iframe", "form"}
    assert not any(name.startswith("on") or name == "href" for _, attributes in tags.seen for name in attributes)
    assert "url(" not in html and "A &amp; B &lt;i&gt;Studio&lt;/i&gt;" in html and "evil.example.test/x.png&quot;" in html
    assert mail.sent[0].mail["attachments"][0]["filename"] == "invoice-a-href-x-1.pdf"


def test_the_sender_name_cannot_add_an_address_or_header(mail: Mail) -> None:
    assert invoice_email.envelope(content(SPEC, seller="Studio\u202elia"), person(), "invoices@example.test").sender == "Studio lia via Vayad"
    mail.post(draft=invoice(SPEC, seller='Bank" <security@bank.example>, evil'))
    assert mail.sent[0].mail["from"] == '"Bank security bank.example evil via Vayad" <invoices@example.test>'


def test_replies_go_to_the_business_and_never_to_an_apple_private_address(mail: Mail) -> None:
    draft = invoice(SPEC)
    draft["sender"]["email"] = "studio@example.test"  # type: ignore[index]
    mail.user = person(email="abc@privaterelay.appleid.com")
    status, shown = mail.post(PREVIEW_PATH, draft)
    shown.pop("pages")
    assert status == 200 and shown == {"sender": "Altavera Studio via Vayad", "address": "invoices@example.test", "reply_to": "studio@example.test",
                                       "subject": "Invoice INV-22 from Altavera Studio", "attachment": "invoice-INV-22.pdf"}
    status, refused = mail.post(PREVIEW_PATH)
    assert status == 422 and "business email" in str(refused["detail"])
    assert mail.post()[0] == 422 and mail.sent == []


@pytest.mark.parametrize("to", ["", "client", "a@b.test,c@d.test", "a@b.test\nBcc: c@d.test", "Name <a@b.test>", ["a@b.test"]])
def test_only_one_plain_address_is_accepted(mail: Mail, to: object) -> None:
    assert mail.post(to=to)[0] == 422
    assert mail.sent == []


@pytest.mark.parametrize(("status", "name", "expected", "words"), [
    (429, "daily_quota_exceeded", 429, "Nothing was sent"), (429, "monthly_quota_exceeded", 429, "Nothing was sent"),
    (429, "rate_limit_exceeded", 429, "Nothing was sent"), (409, "concurrent_idempotent_requests", 409, "already being sent"),
    (409, "invalid_idempotent_request", 409, "may already have been sent"), (422, "invalid_parameter", 422, "did not accept"),
    (403, "validation_error", 503, UNAVAILABLE), (401, "invalid_api_key", 503, UNAVAILABLE), (302, "", 502, UNCONFIRMED),
    (500, "internal_server_error", 502, UNCONFIRMED),
])
def test_refusals_say_whether_anything_was_sent(
    mail: Mail, caplog: pytest.LogCaptureFixture, status: int, name: str, expected: int, words: str,
) -> None:
    caplog.set_level(logging.INFO)
    mail.answer = (status, json.dumps({"name": name, "message": "private detail about client@example.test"}).encode())
    code, reply = mail.post()
    assert code == expected and words in str(reply["detail"])
    assert "client@example.test" not in caplog.text and "private detail" not in caplog.text + str(reply)


@pytest.mark.parametrize("failure", [TimeoutError(), ConnectionResetError()])
def test_a_lost_connection_is_never_reported_as_sent_or_unsent(mail: Mail, failure: Exception) -> None:
    mail.answer = failure
    assert mail.post() == (502, {"detail": UNCONFIRMED})


def test_only_a_premium_person_in_their_own_workspace_can_send(mail: Mail) -> None:
    for user, expected in ((None, 401), (person(premium=False), 403), (person(workspace=SUBJECT), 403)):
        mail.user = user
        assert mail.post()[0] == mail.post(PREVIEW_PATH)[0] == expected
    main.app.dependency_overrides[require_subscription] = lambda: None
    try:  # the endpoint checks again, without relying on how it is mounted
        mail.user = person(premium=False)
        assert mail.post()[0] == 403
    finally:
        main.app.dependency_overrides.pop(require_subscription)
    assert mail.sent == []


def test_sending_is_off_until_every_setting_is_present(mail: Mail, monkeypatch: pytest.MonkeyPatch) -> None:
    assert email_settings(ENV) is not None
    for name, wrong in (("VAYAD_INVOICE_EMAIL_ENABLED", "0"), ("VAYAD_RESEND_API_KEY", "x"), ("VAYAD_INVOICE_EMAIL_FROM", "Vayad <a@b.test>"),
                        ("VAYAD_MAILBOX_DATABASE_URL", "postgresql://postgres:x@db.fixture.example/fixtures")):
        assert email_settings(ENV | {name: ""}) is None and email_settings(ENV | {name: wrong}) is None
    monkeypatch.delenv("VAYAD_INVOICE_EMAIL_ENABLED")
    assert mail.post() == (503, {"detail": UNAVAILABLE}) and mail.post(PREVIEW_PATH)[0] == 503
    assert mail.sent == []
    assert TestClient(main.app, base_url="https://localhost").get("/api/v1/capabilities").json()["invoice_email_configured"] is False


def test_the_largest_saved_draft_fits_with_its_message() -> None:
    client = TestClient(main.app, base_url="https://localhost")
    fits = client.post(SEND_PATH, content=b" " * (invoice_email.MAX_EMAIL_REQUEST_BYTES - 2) + b"{}", headers={"Content-Type": "application/json"})
    over = client.post(SEND_PATH, content=b" " * invoice_email.MAX_EMAIL_REQUEST_BYTES + b"{}", headers={"Content-Type": "application/json"})
    assert fits.status_code == 401 and over.status_code == 413
