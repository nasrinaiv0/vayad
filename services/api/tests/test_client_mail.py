"""Reading only the client: what is asked of each provider, and what is never opened."""
import base64
import json
import logging
import ssl
from collections.abc import Iterator
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlsplit

import pytest

from services.api import client_mail
from services.api.client_mail import MAX_EMAILS, ReadFailed, ReadRefused, read_client
from services.api.mail import GMAIL_SCOPES, OUTLOOK_SCOPES
from services.api.mailbox_smtp import Unreachable
from services.api.mailbox_vault import MailboxProvider, OAuthAccess, PasswordAccess
from services.api.tests.imap_server import ImapServer
from services.api.tests.smtp_server import NAME, certificate

CLIENT = "ana@client.test"
SINCE = datetime(2027, 1, 4, 2, 0, tzinfo=UTC)
SECRET = "A private sentence about paid things"


def b64(text: str) -> str:
    return base64.urlsafe_b64encode(text.encode()).decode().rstrip("=")


def oauth(provider: str) -> OAuthAccess:
    return OAuthAccess(access="reading-access", refresh="r", expires_at=SINCE,
                       scopes=sorted(GMAIL_SCOPES if provider == "gmail" else OUTLOOK_SCOPES))


class Web:
    """Stands in for Google and Microsoft, and keeps every address asked for."""
    def __init__(self) -> None:
        self.answers: dict[str, Any] = {}
        self.asked: list[tuple[str, str]] = []
        self.status = 200

    def get(self, host: str, path: str, token: str, headers: dict[str, str]) -> tuple[int, bytes]:
        assert token == "reading-access"
        self.asked.append((host, path))
        if self.status != 200:
            return self.status, b""
        return 200, json.dumps(next(answer for start, answer in self.answers.items() if path.startswith(start))).encode()


@pytest.fixture
def web(monkeypatch: pytest.MonkeyPatch) -> Web:
    world = Web()
    monkeypatch.setattr(client_mail, "fetch", world.get)
    return world


GMAIL = "/gmail/v1/users/me/messages"


def gmail_message(sender: str, text: str = SECRET, **headers: str) -> tuple[dict[str, Any], dict[str, Any]]:
    rows = [{"name": "From", "value": sender}, *({"name": k.replace("_", "-"), "value": v} for k, v in headers.items())]
    return {"payload": {"headers": rows[:1]}}, {"payload": {"mimeType": "multipart/mixed", "headers": rows, "body": {}, "parts": [
        {"mimeType": "application/pdf", "filename": "receipt.pdf", "body": {"attachmentId": "a"}},
        {"mimeType": "multipart/alternative", "body": {}, "parts": [
            {"mimeType": "text/plain", "filename": "", "body": {"data": b64(text)}},
            {"mimeType": "text/html", "filename": "", "body": {"data": b64("<p>other</p>")}}]}]}}


def test_gmail_is_asked_only_for_this_client(web: Web) -> None:
    head, full = gmail_message(f"Ana <{CLIENT.upper()}>", Subject="Re: Estimate 12", In_Reply_To="<1@x>", References="<0@x>")
    web.answers = {GMAIL + "?q=": {"messages": [{"id": "a1"}]}, GMAIL + "/a1?format=metadata": head, GMAIL + "/a1?format=full": full}
    reading = read_client("gmail", oauth("gmail"), CLIENT, SINCE)
    assert [(e.subject, e.references, e.text, e.automatic) for e in reading.emails] == [("Re: Estimate 12", "<1@x> <0@x>", SECRET, False)]
    assert reading.complete
    first = urlsplit(web.asked[0][1])
    assert first.path == GMAIL and parse_qs(first.query) == {"q": [f'from:"{CLIENT}" after:{int(SINCE.timestamp())}'], "maxResults": [str(MAX_EMAILS + 1)]}
    assert [path for _, path in web.asked[1:]] == [GMAIL + "/a1?format=metadata&metadataHeaders=From", GMAIL + "/a1?format=full"]
    assert {host for host, _ in web.asked} == {"gmail.googleapis.com"}


@pytest.mark.parametrize("sender", [f'"{CLIENT}" <other@else.test>', "not" + CLIENT, f"{CLIENT}, other@else.test", ""])
def test_gmail_never_opens_an_email_from_someone_else(web: Web, sender: str) -> None:
    head, _ = gmail_message(sender)
    web.answers = {GMAIL + "?q=": {"messages": [{"id": "a1"}]}, GMAIL + "/a1?format=metadata": head}
    assert read_client("gmail", oauth("gmail"), CLIENT, SINCE).emails == []
    assert not any("format=full" in path for _, path in web.asked)


def test_no_new_email(web: Web) -> None:
    web.answers = {GMAIL: {"resultSizeEstimate": 0}}
    reading = read_client("gmail", oauth("gmail"), CLIENT, SINCE)
    assert reading.emails == [] and reading.complete


def test_too_many_emails_is_reported_and_none_is_opened(web: Web) -> None:
    web.answers = {GMAIL: {"messages": [{"id": f"a{n}"} for n in range(MAX_EMAILS + 1)]}}
    reading = read_client("gmail", oauth("gmail"), CLIENT, SINCE)
    assert not reading.complete and reading.emails == [] and len(web.asked) == 1


def test_outlook_filters_by_sender_and_leaves_out_quoted_text(web: Web) -> None:
    item = {"from": {"emailAddress": {"address": CLIENT}}, "subject": "Re: Estimate", "uniqueBody": {"contentType": "text", "content": SECRET},
            "internetMessageHeaders": [{"name": "In-Reply-To", "value": "<1@x>"}]}
    other = {**item, "from": {"emailAddress": {"address": "other@else.test"}}}
    web.answers = {"/v1.0/me/messages?": {"value": [item, other]}}
    reading = read_client("outlook", oauth("outlook"), CLIENT, SINCE)
    assert [(e.text, e.references) for e in reading.emails] == [(SECRET, "<1@x>")]
    (host, path), = web.asked
    query = parse_qs(urlsplit(path).query)
    assert host == "graph.microsoft.com" and query["$top"] == [str(MAX_EMAILS + 1)]
    assert query["$filter"] == [f"from/emailAddress/address eq '{CLIENT}' and receivedDateTime ge 2027-01-04T02:00:00Z"]
    assert query["$select"] == ["from,subject,uniqueBody,internetMessageHeaders"]


def test_an_apostrophe_cannot_change_the_outlook_filter(web: Web) -> None:
    web.answers = {"/v1.0/me/messages?": {"value": []}}
    read_client("outlook", oauth("outlook"), "o'hara@client.test", SINCE)
    assert parse_qs(urlsplit(web.asked[0][1]).query)["$filter"][0].startswith("from/emailAddress/address eq 'o''hara@client.test' and ")


@pytest.mark.parametrize("client", ["", "ana", 'ana"@client.test', "ana@client.test OR from:boss@x.test", "a@b.test\r\nx", "*"])
def test_a_client_that_is_not_one_address_is_never_searched(web: Web, client: str) -> None:
    for provider in ("gmail", "outlook"):
        with pytest.raises(ReadFailed):
            read_client(provider, oauth(provider), client, SINCE)
    assert web.asked == []


@pytest.mark.parametrize(("headers", "automatic"), [
    ({"Auto_Submitted": "auto-replied"}, True), ({"Auto_Submitted": "no"}, False), ({"X_Autoreply": "yes"}, True),
    ({"Precedence": "auto_reply"}, True), ({"List_Unsubscribe": "<https://x>"}, True), ({"Subject": "Automatic reply: Away"}, True), ({}, False),
])
def test_automatic_and_bulk_emails_are_marked(web: Web, headers: dict[str, str], automatic: bool) -> None:
    head, full = gmail_message(CLIENT, **headers)
    web.answers = {GMAIL + "?q=": {"messages": [{"id": "a1"}]}, GMAIL + "/a1?format=metadata": head, GMAIL + "/a1?format=full": full}
    assert read_client("gmail", oauth("gmail"), CLIENT, SINCE).emails[0].automatic is automatic


def test_an_html_email_is_read_without_the_message_it_answers(web: Web) -> None:
    head, full = gmail_message(CLIENT)
    page = "<style>p{}</style><div>More&nbsp;time<br>please</div><script>x</script><div class='gmail_quote'>already paid</div><blockquote>paid</blockquote>"
    full["payload"] = {**full["payload"], "mimeType": "text/html", "parts": [], "body": {"data": b64(page)}}
    web.answers = {GMAIL + "?q=": {"messages": [{"id": "a1"}]}, GMAIL + "/a1?format=metadata": head, GMAIL + "/a1?format=full": full}
    assert read_client("gmail", oauth("gmail"), CLIENT, SINCE).emails[0].text.split() == ["More", "time", "please"]


@pytest.mark.parametrize(("status", "error"), [(401, ReadRefused), (403, ReadFailed), (429, ReadFailed), (500, ReadFailed), (302, ReadFailed)])
@pytest.mark.parametrize("provider", ["gmail", "outlook"])
def test_a_failed_check_is_never_an_empty_one(web: Web, provider: MailboxProvider, status: int, error: type[Exception]) -> None:
    web.status = status
    with pytest.raises(error):
        read_client(provider, oauth(provider), CLIENT, SINCE)


@pytest.mark.parametrize("answer", [[], {"messages": "x"}, {"messages": [{"id": "../../x"}]}, {"messages": [{}]}])
def test_an_unexpected_answer_is_a_failed_check(web: Web, answer: object) -> None:
    web.answers = {GMAIL: answer}
    with pytest.raises(ReadFailed):
        read_client("gmail", oauth("gmail"), CLIENT, SINCE)


# ---- App passwords ---------------------------------------------------------------------------------

@pytest.fixture
def inbox(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[ImapServer]:
    pem = certificate(tmp_path)
    running = ImapServer(pem)
    monkeypatch.setattr(client_mail, "IMAP_PORT", running.port)
    monkeypatch.setattr(client_mail, "public_address", lambda host: "127.0.0.1")
    monkeypatch.setattr(client_mail, "tls_context", lambda: ssl.create_default_context(cafile=str(pem)))
    yield running
    running.close()


def password(value: str = "app-password", incoming: str | None = NAME) -> PasswordAccess:
    return PasswordAccess(host="smtp.example.test", port=465, username="me@studio.test", password=value, incoming=incoming)


def raw(sender: str, text: str = SECRET) -> bytes:
    return (f"From: {sender}\r\nSubject: Re: Estimate 12\r\nIn-Reply-To: <1@x>\r\nMIME-Version: 1.0\r\n"
            f"Content-Type: text/plain; charset=utf-8\r\n\r\n{text}\r\n").encode()


def test_an_app_password_opens_the_inbox_read_only_and_only_the_clients_new_emails(inbox: ImapServer) -> None:
    inbox.found = [4, 5, 6]
    inbox.mail = {4: ("04-Jan-2027 01:00:00 +0000", raw(CLIENT, "too old")), 5: ("04-Jan-2027 11:00:00 +0800", raw(f"Ana <{CLIENT}>")),
                  6: ("04-Jan-2027 03:00:00 +0000", raw(f'"{CLIENT}" <other@else.test>', "not yours"))}
    reading = read_client("other", password(), CLIENT, SINCE)
    assert [(e.text.strip(), e.references) for e in reading.emails] == [(SECRET, "<1@x>")]
    asked = [row for row in inbox.commands if row not in ("CAPABILITY", "LOGIN", "LOGOUT")]
    assert asked[0] == "EXAMINE INBOX"
    assert asked[1] == f'UID SEARCH FROM "{CLIENT}" SINCE 03-Jan-2027'
    assert [row for row in asked if "BODY.PEEK[]" in row] == ["UID FETCH 5 (BODY.PEEK[]<0.300000>)"]
    assert all("PEEK" in row for row in asked if "FETCH" in row)


def test_yahoo_and_icloud_have_fixed_inbox_servers(monkeypatch: pytest.MonkeyPatch) -> None:
    names: list[str] = []

    def look_up(host: str) -> str:
        names.append(host)
        raise Unreachable("stop")
    monkeypatch.setattr(client_mail, "public_address", look_up)
    for provider in ("yahoo", "icloud"):
        with pytest.raises(ReadFailed):
            read_client(provider, password(incoming=None), CLIENT, SINCE)
    assert names == ["imap.mail.yahoo.com", "imap.mail.me.com"]
    with pytest.raises(ReadFailed):
        read_client("other", password(incoming=None), CLIENT, SINCE)
    assert len(names) == 2


def test_a_refused_password_is_told_apart_from_a_busy_server(inbox: ImapServer, caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.DEBUG)
    with pytest.raises(ReadRefused):
        read_client("other", password("wrong"), CLIENT, SINCE)
    inbox.refusal = "NO [UNAVAILABLE] later"
    with pytest.raises(ReadFailed):
        read_client("other", password("wrong"), CLIENT, SINCE)
    assert "wrong" not in caplog.text and "secret-detail" not in caplog.text


def test_checking_reading_signs_in_and_looks_at_nothing(inbox: ImapServer) -> None:
    client_mail.check_reading("other", password())
    assert [row for row in inbox.commands if row != "CAPABILITY"] == ["LOGIN", "EXAMINE INBOX", "LOGOUT"]


def test_nothing_that_was_read_is_logged(web: Web, caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.DEBUG)
    head, full = gmail_message(CLIENT, Subject="Private subject")
    web.answers = {GMAIL + "?q=": {"messages": [{"id": "a1"}]}, GMAIL + "/a1?format=metadata": head, GMAIL + "/a1?format=full": full}
    reading = read_client("gmail", oauth("gmail"), CLIENT, SINCE)
    assert SECRET not in caplog.text + repr(reading) and "Private subject" not in caplog.text + repr(reading) and CLIENT not in caplog.text


def test_only_one_file_can_read_mail() -> None:
    folder = Path(client_mail.__file__).parent
    readers = {path.name for path in folder.glob("*.py")
               if any(word in path.read_text() for word in ("imaplib", "/me/messages?", "users/me/messages?", "/mailFolders"))}
    assert readers == {"client_mail.py"}


@pytest.mark.parametrize(("provider", "answer"), [
    ("gmail", {"messages": [], "nextPageToken": "more"}),
    ("outlook", {"value": [], "@odata.nextLink": "https://example.test/never-follow"}),
])
def test_a_partial_inbox_can_never_authorize_a_reminder(web: Web, provider: MailboxProvider, answer: dict[str, object]) -> None:
    web.answers = {"/": answer}
    assert not read_client(provider, oauth(provider), CLIENT, SINCE).complete
    assert len(web.asked) == 1


@pytest.mark.parametrize("answer", [{}, {"resultSizeEstimate": 2}, {"messages": [{"id": None}]}])
def test_gmail_requires_evidence_of_a_finished_search(web: Web, answer: dict[str, object]) -> None:
    web.answers = {"/": answer}
    with pytest.raises(ReadFailed):
        read_client("gmail", oauth("gmail"), CLIENT, SINCE)
    assert len(web.asked) == 1
