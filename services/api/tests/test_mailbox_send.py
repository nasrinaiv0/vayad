"""Emailing a draft from the person's own mailbox: the same message everywhere, sent at most once."""
import base64
import json
import logging
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from email import message_from_bytes, policy
from email.message import EmailMessage
from typing import Any
from uuid import UUID, uuid4

import psycopg
import pytest
from fastapi.testclient import TestClient

from services.api import invoice_email, mailbox_send, mailbox_store, main
from services.api.auth import VerifiedPrincipal, checked_identity
from services.api.designs import BUILT_IN
from services.api.invoice_email import PREVIEW_PATH, SEND_PATH
from services.api.mail import GMAIL_SCOPES, OUTLOOK_SCOPES
from services.api.mailbox_smtp import SignInRefused, Unreachable
from services.api.mailbox_vault import (
    MailboxBinding,
    MailboxProvider,
    OAuthAccess,
    PasswordAccess,
    seal,
    unseal,
)
from services.api.tests.mailbox_fixtures import ENV, SUBJECT, Tables, person
from services.api.tests.test_design_pdf import body as invoice
from services.api.tests.test_invoice_email import ENV as RESEND

SPEC = BUILT_IN["emerald"]
ADDRESS = "studio@example.test"


class World:
    def __init__(self) -> None:
        self.tables = Tables()
        self.user: VerifiedPrincipal | None = person()
        self.requests: list[tuple[str, bytes, dict[str, str]]] = []
        self.answer: int | Exception = 200
        self.smtp: list[tuple[PasswordAccess, str, str, bytes]] = []
        self.smtp_answer: str | Exception = "accepted"
        self.renewals = 0
        self.renewal: tuple[int, dict[str, Any]] = (200, {"access_token": "renewed-access", "expires_in": 3600, "token_type": "Bearer"})

    def provider(self, url: str, body: bytes, headers: dict[str, str]) -> int:
        assert self.tables.open == 0, "no database connection is held while a provider answers"
        self.requests.append((url, body, headers))
        if isinstance(self.answer, Exception):
            raise self.answer
        return self.answer

    def deliver(self, access: PasswordAccess, sender: str, to: str, message: bytes) -> str:
        assert self.tables.open == 0
        self.smtp.append((access, sender, to, message))
        if isinstance(self.smtp_answer, Exception):
            raise self.smtp_answer
        return self.smtp_answer

    def post(self, url: str, *, headers: dict[str, str], body: bytes) -> tuple[int, dict[str, str], bytes]:
        self.renewals += 1
        return self.renewal[0], {}, json.dumps(self.renewal[1]).encode()

    def connect(self, provider: MailboxProvider, *, minutes: int = 30) -> UUID:
        setup = mailbox_store.mailbox_setup()
        assert setup is not None
        box = MailboxBinding(UUID(SUBJECT), uuid4(), provider, ADDRESS)
        access: OAuthAccess | PasswordAccess = PasswordAccess(host="smtp.example.test", port=465, username=ADDRESS, password="pw")
        if provider in ("gmail", "outlook"):
            access = OAuthAccess(access="stored-access", refresh="stored-refresh", expires_at=datetime.now(UTC) + timedelta(minutes=minutes),
                                 scopes=sorted(GMAIL_SCOPES if provider == "gmail" else OUTLOOK_SCOPES))
        self.tables.save_mailbox(box.mailbox, provider, ADDRESS, seal(setup.keys, box, access))
        return box.mailbox

    def send(self, mailbox: UUID | None, path: str = SEND_PATH, **changes: object) -> tuple[int, dict[str, Any]]:
        body: dict[str, object] = {"draft": invoice(SPEC), "mailbox_id": str(mailbox) if mailbox else None}
        if path == SEND_PATH:
            body |= {"to": "client@example.test", "message": "Hello,\nHere is the invoice. Dziękuję",
                     "send_id": "93000000-0000-4000-8000-000000000001"} | changes
        answer = TestClient(main.app, base_url="https://localhost").post(path, json=body)
        return answer.status_code, answer.json()


@pytest.fixture
def world(monkeypatch: pytest.MonkeyPatch) -> Iterator[World]:
    state = World()
    for name, value in ENV.items():
        monkeypatch.setenv(name, value)
    for name in RESEND.keys() - ENV.keys():
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setattr(psycopg, "connect", state.tables.connect)
    monkeypatch.setattr(mailbox_send, "post", state.provider)
    monkeypatch.setattr(mailbox_send, "deliver", state.deliver)
    monkeypatch.setattr(mailbox_send, "token_transport", state)
    main.app.dependency_overrides[checked_identity] = lambda: state.user
    yield state
    main.app.dependency_overrides.pop(checked_identity, None)


def parts(raw: bytes) -> tuple[EmailMessage, str, str, dict[str, bytes], bytes]:
    message = message_from_bytes(raw, policy=policy.default)
    assert isinstance(message, EmailMessage)
    html, text = message.get_body(("html",)), message.get_body(("plain",))
    assert html is not None and text is not None
    pictures = {str(p["Content-ID"]): p.get_content() for p in message.walk() if p.get_content_maintype() == "image"}
    [pdf] = [p for p in message.iter_attachments() if p.get_content_type() == "application/pdf"]
    return message, html.get_content(), text.get_content(), pictures, pdf.get_content()


def check_mime(raw: bytes) -> str:
    message, html, text, pictures, pdf = parts(raw)
    assert message["From"] == f"Altavera Studio <{ADDRESS}>" and message["To"] == "client@example.test"
    assert message["Subject"] == "Invoice INV-22 from Altavera Studio" and message["Message-ID"] and message["Date"]
    assert pdf.startswith(b"%PDF-") and list(pictures) == ["<page-1>"] and 'src="cid:page-1"' in html
    assert "Dziękuję" in html and "Dziękuję" in text and "PHP 224.00" in text and f"reach them at {ADDRESS}" in html
    assert raw.isascii() and all(len(line) <= 998 for line in raw.split(b"\r\n")) and b"\n" not in raw.replace(b"\r\n", b"")
    return html


def test_every_mailbox_sends_the_same_invoice(world: World) -> None:
    assert world.send(world.connect("yahoo")) == (200, {"status": "accepted", "to": "client@example.test"})
    [(access, sender, to, raw)] = world.smtp
    assert (access.password, sender, to) == ("pw", ADDRESS, "client@example.test")
    html = check_mime(raw)

    world.send(world.connect("gmail"))
    url, raw, headers = world.requests.pop()
    assert url == "https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send?uploadType=media"
    assert headers["Content-Type"] == "message/rfc822" and headers["Authorization"] == "Bearer stored-access"
    assert check_mime(raw) == html

    world.answer = 202
    world.send(world.connect("outlook"))
    url, raw, headers = world.requests.pop()
    assert url == "https://graph.microsoft.com/v1.0/me/sendMail" and headers["Content-Type"] == "application/json"
    sent = json.loads(raw)
    message = sent["message"]
    assert sent["saveToSentItems"] is True and message["body"] == {"contentType": "HTML", "content": html.replace("\r\n", "\n").rstrip("\n")}
    assert message["toRecipients"] == [{"emailAddress": {"address": "client@example.test"}}]
    pdf, page = message["attachments"]
    assert pdf["name"] == "invoice-INV-22.pdf" and pdf["isInline"] is False and base64.b64decode(pdf["contentBytes"]).startswith(b"%PDF-")
    assert page["isInline"] is True and page["contentId"] == "page-1" and page["@odata.type"] == "#microsoft.graph.fileAttachment"


def test_the_review_names_the_address_it_will_come_from(world: World) -> None:
    status, shown = world.send(world.connect("yahoo"), PREVIEW_PATH)
    shown.pop("pages")
    assert status == 200 and shown == {"sender": "Altavera Studio", "address": ADDRESS, "reply_to": ADDRESS,
                                       "subject": "Invoice INV-22 from Altavera Studio", "attachment": "invoice-INV-22.pdf"}
    assert world.smtp == [] and world.tables.claims == {}


def test_one_email_is_sent_once(world: World) -> None:
    box = world.connect("yahoo")
    first = world.send(box)
    assert world.send(box) == first and len(world.smtp) == 1
    assert world.send(box, message="Changed")[0] == 200 and len(world.smtp) == 2


def test_a_days_limit_stops_the_email_before_the_mailbox_is_opened(world: World) -> None:
    box = world.connect("yahoo")
    world.tables.over = "emails"
    status, reply = world.send(box)
    assert status == 429 and "200 emails" in reply["detail"] and "Nothing was sent" in reply["detail"]
    assert world.smtp == [] and world.tables.claims == {}


def test_an_unknown_result_is_never_repeated(world: World) -> None:
    box = world.connect("yahoo")
    world.smtp_answer = "unknown"
    status, reply = world.send(box)
    assert status == 502 and "couldn't confirm" in reply["detail"] and "won't be sent twice" not in reply["detail"]
    world.smtp_answer = "accepted"
    status, reply = world.send(box)
    assert status == 502 and "may already have been sent" in reply["detail"] and len(world.smtp) == 1


@pytest.mark.parametrize(("answer", "expected", "words"), [
    ("bad_recipient", 422, "address"), ("later", 503, "Nothing was sent"),
    ("refused", 422, "didn't accept this message"), (SignInRefused("x"), 409, "Connect studio@example.test again"),
    (Unreachable("x"), 503, "Nothing was sent")])
def test_a_message_that_was_not_sent_can_be_tried_again(world: World, answer: str | Exception, expected: int, words: str) -> None:
    box = world.connect("yahoo")
    world.smtp_answer = answer
    status, reply = world.send(box)
    assert status == expected and words in reply["detail"] and world.tables.claims == {}
    assert world.tables.boxes[box]["refused"] is isinstance(answer, SignInRefused)


@pytest.mark.parametrize(("provider", "answer", "expected", "kept"), [
    ("gmail", 401, 409, False), ("gmail", 400, 422, False), ("gmail", 429, 503, False), ("gmail", 403, 503, False),
    ("gmail", 500, 502, True), ("gmail", 302, 502, True), ("gmail", 202, 502, True), ("outlook", 200, 502, True), ("outlook", 413, 413, False),
    ("outlook", 408, 502, True), ("gmail", ConnectionResetError(), 502, True), ("outlook", Unreachable("x"), 503, False)])
def test_provider_answers_say_whether_anything_was_sent(
    world: World, provider: MailboxProvider, answer: int | Exception, expected: int, kept: bool,
) -> None:
    box = world.connect(provider)
    world.answer = answer
    status, reply = world.send(box)
    assert status == expected and bool(world.tables.claims) is kept, reply
    assert world.tables.boxes[box]["refused"] is (answer == 401)


def test_expired_access_is_renewed_once_and_kept(world: World) -> None:
    box = world.connect("gmail", minutes=0)
    assert world.send(box)[0] == 200 and world.renewals == 1
    assert world.requests[0][2]["Authorization"] == "Bearer renewed-access"
    world.send(box, message="Second")
    assert world.renewals == 1
    setup = mailbox_store.mailbox_setup()
    assert setup is not None
    stored = unseal(setup.keys, MailboxBinding(UUID(SUBJECT), box, "gmail", ADDRESS), world.tables.boxes[box]["credential"])
    assert isinstance(stored, OAuthAccess) and stored.refresh == "stored-refresh"


@pytest.mark.parametrize(("status", "expected", "ended"), [(400, 409, True), (500, 503, False), (401, 503, False)])
def test_only_ended_access_asks_the_person_to_connect_again(world: World, status: int, expected: int, ended: bool) -> None:
    box = world.connect("outlook", minutes=0)
    world.renewal = (status, {})
    assert world.send(box)[0] == expected and world.requests == [] and world.tables.claims == {}
    assert world.tables.boxes[box]["refused"] is ended


def test_a_mailbox_that_is_gone_or_refused_sends_nothing(world: World) -> None:
    status, reply = world.send(uuid4())
    assert status == 404 and "no longer connected" in reply["detail"]
    box = world.connect("yahoo")
    world.tables.flag_mailbox(box)
    assert world.send(box)[0] == world.send(box, PREVIEW_PATH)[0] == 409 and world.smtp == []


def test_an_invoice_too_large_for_outlook_is_stopped_first(world: World, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(mailbox_send, "GRAPH_LIMIT", 1000)
    status, reply = world.send(world.connect("outlook"))
    assert status == 413 and "too large" in reply["detail"] and world.requests == [] and world.tables.claims == {}


def test_without_a_mailbox_vayad_sends_only_when_it_is_set_up(world: World, monkeypatch: pytest.MonkeyPatch) -> None:
    status, _ = world.send(None)
    assert status == 503 and world.send(None, PREVIEW_PATH)[0] == 503
    for name, value in RESEND.items():
        monkeypatch.setenv(name, value)
    monkeypatch.setattr(invoice_email, "transport", lambda body, headers: (200, b"{}"))
    assert world.send(None)[0] == 200
    assert world.tables.calls == ["claim_mailbox_send", "finish_mailbox_send"]  # counted, and no mailbox was read
    assert world.send(None, PREVIEW_PATH)[1]["address"] == RESEND["VAYAD_INVOICE_EMAIL_FROM"]


def test_a_settling_failure_never_hides_an_accepted_email(world: World, monkeypatch: pytest.MonkeyPatch) -> None:
    def fail(*_: object) -> None:
        raise psycopg.OperationalError("lost")
    monkeypatch.setattr(world.tables, "finish_mailbox_send", fail)
    assert world.send(world.connect("yahoo"))[0] == 200
    for name, value in RESEND.items():
        monkeypatch.setenv(name, value)
    monkeypatch.setattr(invoice_email, "transport", lambda body, headers: (200, b"{}"))
    assert world.send(None)[0] == 200


def test_nothing_private_is_logged(world: World, caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.DEBUG)
    world.answer = 500
    world.send(world.connect("gmail"))
    world.smtp_answer = SignInRefused("x")
    world.send(world.connect("yahoo"))
    for secret in ("stored-access", "client@example.test", ADDRESS, "Dziękuję"):
        assert secret not in caplog.text


def test_the_provider_request_goes_only_to_the_two_send_addresses() -> None:
    with pytest.raises(ValueError):
        mailbox_send._post("https://evil.example.test/send", b"", {})


@pytest.mark.parametrize(("payload", "expected"), [
    (b'{"id":"a43f"}', 200), (b'{}', 502), (b'{"id":123}', 502), (b'{"id":""}', 502),
    (b'{"id":"one","id":"two"}', 502), (b'{"id":"partial"', 502), (b" " * 65536 + b'{"id":"a"}', 502),
])
def test_google_acceptance_requires_a_message_identifier(
    world: World, monkeypatch: pytest.MonkeyPatch, payload: bytes, expected: int,
) -> None:
    from unittest.mock import MagicMock
    connection = MagicMock()
    response = connection.return_value.getresponse.return_value.__enter__.return_value
    response.status = 200
    response.read.return_value = payload
    response.length = len(payload)
    monkeypatch.setattr(mailbox_send, "HTTPSConnection", connection)
    monkeypatch.setattr(mailbox_send, "post", mailbox_send._post)
    box = world.connect("gmail")
    assert world.send(box)[0] == expected
    assert world.send(box)[0] == expected
    connection.return_value.request.assert_called_once()
