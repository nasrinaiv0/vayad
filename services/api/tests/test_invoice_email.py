"""Emailing a draft: one confirmed message, the same PDF as a download, and truthful results."""
import base64
import json
import logging
from html.parser import HTMLParser
from io import BytesIO
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from services.api import invoice_email, main
from services.api.auth import VerifiedPrincipal, checked_identity, require_subscription
from services.api.designs import BUILT_IN
from services.api.draft_snapshots import PNG_PREFIX
from services.api.invoice_email import (
    PREVIEW_PATH,
    SEND_PATH,
    UNAVAILABLE,
    UNCONFIRMED,
    email_settings,
)
from services.api.tests.test_design_pdf import body as invoice

ENV = {"VAYAD_INVOICE_EMAIL_ENABLED": "1", "VAYAD_RESEND_API_KEY": "re_test_key_0000",
       "VAYAD_INVOICE_EMAIL_FROM": "invoices@example.test"}
SUBJECT = "11111111-1111-4111-8111-111111111111"
SPEC = BUILT_IN["emerald"]


def person(**changes: object) -> VerifiedPrincipal:
    values: dict[str, object] = {"subject": SUBJECT, "workspace": f"personal:{SUBJECT}", "premium": True, "email": "owner@example.test"}
    return VerifiedPrincipal(**(values | changes))  # type: ignore[arg-type]


class Mail:
    def __init__(self) -> None:
        self.sent: list[SimpleNamespace] = []
        self.answer: tuple[int, bytes] | Exception = (200, b'{"id":"4ef9a417-02e9-4d39-ad75-9611e0fcc33c"}')
        self.user: VerifiedPrincipal | None = person()

    def __call__(self, body: bytes, headers: dict[str, str]) -> tuple[int, bytes]:
        self.sent.append(SimpleNamespace(raw=body, headers=headers, mail=json.loads(body)))
        if isinstance(self.answer, Exception):
            raise self.answer
        return self.answer

    def post(self, path: str = SEND_PATH, draft: dict[str, object] | None = None, **changes: object) -> tuple[int, dict[str, object]]:
        content: dict[str, object] = {"draft": draft or invoice(SPEC)}
        if path == SEND_PATH:
            content |= {"to": "client@example.test", "message": "Hello,\nHere is the estimate.",
                        "send_id": "93000000-0000-4000-8000-000000000001"} | changes
        response = TestClient(main.app, base_url="https://localhost").post(path, json=content)
        return response.status_code, response.json()


@pytest.fixture
def mail(monkeypatch: pytest.MonkeyPatch) -> object:
    state = Mail()
    for name, value in ENV.items():
        monkeypatch.setenv(name, value)
    monkeypatch.setattr(invoice_email, "transport", state)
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
    assert message["subject"] == "Estimate EST-22 from Altavera Studio"
    [pdf] = message["attachments"]
    assert pdf["filename"] == "estimate-EST-22.pdf" and pdf["content_type"] == "application/pdf"
    data = base64.b64decode(pdf["content"], validate=True)
    assert data.startswith(b"%PDF-") and data.rstrip().endswith(b"%%EOF")
    # 2 lines of 2 x 62.50, less 20%, plus 12%: worked out by the server, in both versions of the message.
    for version in (message["html"], message["text"]):
        assert "PHP 224.00" in version and "not a tax invoice" in version and "Here is the estimate." in version
    assert sent.headers["Authorization"] == "Bearer re_test_key_0000"


def test_a_retry_is_byte_for_byte_the_same_and_any_change_is_a_new_message(mail: Mail) -> None:
    mail.post()
    mail.post()
    first, second = mail.sent
    assert first.raw == second.raw and first.headers["Idempotency-Key"] == second.headers["Idempotency-Key"]
    assert len(first.headers["Idempotency-Key"]) <= 256
    for change in ({"to": "other@example.test"}, {"message": "Changed"}, {"send_id": "93000000-0000-4000-8000-000000000002"},
                   {"draft": invoice(SPEC, items=3)}):
        mail.post(**change)
    mail.user = person(subject="22222222-2222-4222-8222-222222222222", workspace="personal:22222222-2222-4222-8222-222222222222")
    mail.post()
    assert len({sent.headers["Idempotency-Key"] for sent in mail.sent}) == 6


def test_the_pdf_layouts_without_a_premium_design_are_repeatable_too(mail: Mail) -> None:
    draft = invoice(SPEC, presentation={"sender_label": "Altavera Studio", "catalog_template": {"id": "VAY-090", "orientation": "landscape"}})
    assert mail.post(draft=draft)[0] == mail.post(draft=draft)[0] == 200
    assert mail.sent[0].raw == mail.sent[1].raw


class Tags(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.seen: list[tuple[str, dict[str, str | None]]] = []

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
    assert not {tag for tag, _ in tags.seen} & {"img", "script", "a", "i", "link", "iframe", "form"}
    assert not any(name.startswith("on") or name in ("src", "href") for _, attributes in tags.seen for name in attributes)
    assert "url(" not in html and "A &amp; B &lt;i&gt;Studio&lt;/i&gt;" in html
    assert mail.sent[0].mail["attachments"][0]["filename"] == "estimate-a-href-x-1.pdf"


def test_the_sender_name_cannot_add_an_address_or_header(mail: Mail) -> None:
    assert mail.post(PREVIEW_PATH, invoice(SPEC, seller="Studio\u202elia"))[1]["sender"] == "Studio lia via Vayad"
    mail.post(draft=invoice(SPEC, seller='Bank" <security@bank.example>, evil'))
    assert mail.sent[0].mail["from"] == '"Bank security bank.example evil via Vayad" <invoices@example.test>'


def test_the_logo_travels_inside_the_message(mail: Mail) -> None:
    output = BytesIO()
    Image.new("RGB", (64, 64), "#123524").save(output, "PNG")
    logo = PNG_PREFIX + base64.b64encode(output.getvalue()).decode()
    draft = invoice(SPEC)
    draft["presentation"]["logo_png"] = logo  # type: ignore[index]
    assert mail.post(draft=draft)[0] == 200
    message = mail.sent[0].mail
    assert message["attachments"][1] == {"filename": "logo.png", "content": logo.removeprefix(PNG_PREFIX),
                                         "content_type": "image/png", "content_id": "logo"}
    assert 'src="cid:logo"' in message["html"]


def test_long_drafts_are_summarized(mail: Mail) -> None:
    mail.post(draft=invoice(SPEC, items=9))
    html = mail.sent[0].mail["html"]
    assert "Service 6" in html and "Service 7" not in html and "3 more items in the attached PDF" in html


def test_replies_go_to_the_business_and_never_to_an_apple_private_address(mail: Mail) -> None:
    draft = invoice(SPEC)
    draft["sender"]["email"] = "studio@example.test"  # type: ignore[index]
    mail.user = person(email="abc@privaterelay.appleid.com")
    status, shown = mail.post(PREVIEW_PATH, draft)
    assert status == 200 and shown == {"sender": "Altavera Studio via Vayad", "reply_to": "studio@example.test",
                                       "subject": "Estimate EST-22 from Altavera Studio", "attachment": "estimate-EST-22.pdf"}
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
    for name, wrong in (("VAYAD_INVOICE_EMAIL_ENABLED", "0"), ("VAYAD_RESEND_API_KEY", "x"), ("VAYAD_INVOICE_EMAIL_FROM", "Vayad <a@b.test>")):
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
