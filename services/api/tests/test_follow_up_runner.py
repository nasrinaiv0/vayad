"""The scheduled job: read the client first, then send at most one reminder. Never both unsure and sent."""
import json
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, date, datetime, timedelta
from email import message_from_bytes, policy
from email.message import EmailMessage
from pathlib import Path
from types import SimpleNamespace
from typing import Any
from uuid import UUID, uuid4

import psycopg
import pytest
from fastapi.testclient import TestClient

from services.api import follow_up_runner, mailbox_send, main
from services.api.client_mail import ReadFailed, Reading, ReadRefused
from services.api.client_reply import ClientEmail
from services.api.draft_snapshots import DraftContent, create_snapshot
from services.api.follow_ups import VERSION, choice_token
from services.api.mail import GMAIL_SCOPES, OUTLOOK_SCOPES
from services.api.mail_connections import decode_key
from services.api.mail_look import STANDARD
from services.api.mail_tokens import READING
from services.api.mailbox_smtp import SignInRefused, Unreachable
from services.api.mailbox_store import mailbox_setup
from services.api.mailbox_vault import MailboxBinding, OAuthAccess, PasswordAccess, seal, unseal
from services.api.tests.mailbox_fixtures import ENV, FOLLOW_UP_ENV, SUBJECT

PATH = "/api/v1/automation/internal/follow-ups"
SECRET = "fixture" * 6
ADDRESS, CLIENT = "studio@example.test", "client@example.test"
FIRST_ID = "<first@example.test>"


class Job:
    """The database functions and the providers. supabase/tests/automatic-follow-ups.sql checks the real functions."""
    def __init__(self) -> None:
        self.waiting: list[tuple[Any, ...]] = []
        self.decided: list[tuple[UUID, str]] = []
        self.finished: list[tuple[UUID, str]] = []
        self.renewed: list[tuple[bytes, bytes]] = []
        self.asked: list[tuple[Any, ...]] = []
        self.allow = True
        self.invoices: list[tuple[UUID, UUID]] = []
        self.invoice: str | None | Exception = saved_invoice()
        self.after_read: str | None = None
        self.keep_renewal = True
        self.failure: Exception | None = None
        self.open = 0
        self.reads: list[tuple[str, Any, str, datetime]] = []
        self.reading: Reading | Exception = Reading()
        self.posts: list[tuple[str, bytes, dict[str, str]]] = []
        self.status: int | Exception = 200
        self.smtp: list[tuple[str, str, bytes]] = []
        self.smtp_answer: str | Exception = "accepted"
        self.renewal: tuple[int, dict[str, Any]] = (200, {"access_token": "renewed-access", "expires_in": 3600, "token_type": "Bearer"})

    @contextmanager
    def connect(self, url: str, **options: object) -> Iterator[Job]:
        assert "vayad_follow_up_login" in url and options["sslmode"] == "verify-full"
        self.open += 1
        try:
            yield self
        finally:
            self.open -= 1

    def execute(self, sql: object, params: tuple[Any, ...] = ()) -> SimpleNamespace:
        text = str(sql)
        row: object = (True,)
        if "vayad_private." in text:
            if self.failure:
                raise self.failure
            assert text.count("%s") == len(params)
            row = getattr(self, text.split("vayad_private.")[1].split("(")[0])(*params)
        return SimpleNamespace(fetchone=lambda: row)

    def take_follow_up(self, version: str, providers: list[str]) -> tuple[Any, ...] | None:
        self.asked.append((version, providers))
        return self.waiting.pop(0) if self.waiting else None

    def decide_follow_up(self, item: UUID, lease: UUID, on: date, outcome: str, version: str, providers: list[str]) -> tuple[bool]:
        self.decided.append((item, outcome))
        return (outcome == "send" and self.allow,)

    def finish_follow_up(self, item: UUID, lease: UUID, result: str) -> tuple[None]:
        self.finished.append((item, result))
        return (None,)

    def read_follow_up_invoice(self, item: UUID, lease: UUID) -> tuple[str | None]:
        self.invoices.append((item, lease))
        if isinstance(self.invoice, Exception):
            raise self.invoice
        return (self.invoice,)

    def renew_follow_up_mailbox(self, item: UUID, lease: UUID, old: bytes, new: bytes) -> tuple[bool]:
        self.renewed.append((old, new))
        return (self.keep_renewal,)

    def read(self, provider: str, access: Any, client: str, since: datetime) -> Reading:
        assert self.open == 0, "no database connection is held while a mailbox answers"
        self.reads.append((provider, access, client, since))
        if isinstance(self.reading, Exception):
            raise self.reading
        if self.after_read:
            self.invoice = self.after_read
        return self.reading

    def http(self, url: str, body: bytes, headers: dict[str, str]) -> int:
        assert self.open == 0 and self.decided
        self.posts.append((url, body, headers))
        if isinstance(self.status, Exception):
            raise self.status
        return self.status

    def deliver(self, access: PasswordAccess, sender: str, to: str, message: bytes) -> str:
        assert self.open == 0 and self.decided
        self.smtp.append((sender, to, message))
        if isinstance(self.smtp_answer, Exception):
            raise self.smtp_answer
        return self.smtp_answer

    def post(self, url: str, *, headers: dict[str, str], body: bytes) -> tuple[int, dict[str, str], bytes]:
        return self.renewal[0], {}, json.dumps(self.renewal[1]).encode()

    def add(self, provider: str = "yahoo", *, kind: str = "due", minutes: int = 30, reading: bool = True, **changes: object) -> UUID:
        setup = mailbox_setup()
        assert setup is not None
        item = uuid4()
        box = MailboxBinding(UUID(SUBJECT), uuid4(), provider, ADDRESS)  # type: ignore[arg-type]
        access: OAuthAccess | PasswordAccess = PasswordAccess(host="smtp.example.test", port=465, username=ADDRESS, password="pw")
        if provider in ("gmail", "outlook"):
            scopes = [*(GMAIL_SCOPES if provider == "gmail" else OUTLOOK_SCOPES), *([READING[provider]] if reading else [])]  # type: ignore[index]
            access = OAuthAccess(access="stored-access", refresh="stored-refresh",
                                 expires_at=datetime.now(UTC) + timedelta(minutes=minutes), scopes=sorted(scopes))
        row: dict[str, object] = {
            "id": item, "lease": uuid4(), "owner_id": UUID(SUBJECT), "mailbox_id": box.mailbox, "provider": provider, "mailbox_address": ADDRESS,
            "credential": seal(setup.keys, box, access), "client_address": CLIENT, "business": "Altavera <Studio>", "label": "EST-22",
            "amount": "PHP 250.00", "subject": "Estimate EST-22 from Altavera", "message_id": FIRST_ID, "due_date": date(2027, 1, 10),
            "wording": {k: f"Hi <Ana>,\n{k} text" for k in ("before", "due", "after", "weekly", "chosen")}, "kind": kind,
            "send_on": date(2027, 1, 10), "read_from": datetime(2027, 1, 7, 1, 0, tzinfo=UTC)} | changes
        self.waiting.append(tuple(row.values()))
        self.box = box
        return item


def run(expected: int = 200, secret: str = SECRET) -> Any:
    answer = TestClient(main.app, base_url="https://localhost").get(PATH, headers={"Authorization": f"Bearer {secret}"})
    assert answer.status_code == expected, answer.text
    return answer.json()


@pytest.fixture
def job(monkeypatch: pytest.MonkeyPatch) -> Job:
    state = Job()
    for name, value in (ENV | FOLLOW_UP_ENV | {"CRON_SECRET": SECRET}).items():
        monkeypatch.setenv(name, value)
    monkeypatch.setattr(psycopg, "connect", state.connect)
    monkeypatch.setattr(follow_up_runner, "read_client", state.read)
    monkeypatch.setattr(follow_up_runner, "THREADS", 1)
    monkeypatch.setattr(mailbox_send, "post", state.http)
    monkeypatch.setattr(mailbox_send, "deliver", state.deliver)
    monkeypatch.setattr(mailbox_send, "token_transport", state)
    return state


def wrote(text: str) -> Reading:
    return Reading([ClientEmail(subject="Re: Estimate EST-22", references=FIRST_ID, text=text, automatic=False)])


def test_a_reminder_goes_out_in_the_same_conversation(job: Job) -> None:
    item = job.add()
    assert run() == {"handled": 1, "sent": 1}
    assert job.asked[0] == (VERSION, ["gmail", "outlook", "yahoo", "icloud", "other"])
    [(provider, access, client, since)] = job.reads
    assert (provider, client, since) == ("yahoo", CLIENT, datetime(2027, 1, 7, 1, 0, tzinfo=UTC)) and access.password == "pw"
    assert job.decided == [(item, "send")] and job.finished == [(item, "sent")]
    [(sender, to, raw)] = job.smtp
    message = message_from_bytes(raw, policy=policy.default)
    assert isinstance(message, EmailMessage) and (sender, to) == (ADDRESS, CLIENT)
    assert message["Subject"] == "Re: Estimate EST-22 from Altavera" and message["In-Reply-To"] == message["References"] == FIRST_ID
    assert message["Auto-Submitted"] == "auto-generated" and message["Message-ID"] != FIRST_ID and not list(message.iter_attachments())
    html, text = message.get_body(("html",)), message.get_body(("plain",))
    assert html is not None and text is not None
    link = f"https://vayad.example/#pay-date/{choice_token(decode_key(ENV['VAYAD_MAIL_STATE_KEY']), item)}"
    for part, name in ((html.get_content(), "Hi &lt;Ana&gt;,<br>due text"), (text.get_content().replace("\r\n", "\n"), "Hi <Ana>,\ndue text")):
        assert name in part and link in part and "Choose when to pay" in part and "PHP 250.00" in part and "Jan 10, 2027" in part
        assert "Invoice EST-22" in part and "not a tax invoice" not in part
    assert "<Ana>" not in html.get_content() and "<Studio>" not in html.get_content()


def saved_invoice(paid: str = "0", balance: str = "250.00") -> str:
    content = DraftContent.model_validate({
        "client_name": "Dirk", "payment_terms_days": 30, "draft_number": "EST-22", "sender": {"name": "NasrinAI <Software> Development"},
        "invoice": {"currency": "PHP", "issue_date": "2026-12-11", "due_date": "2027-01-10",
                    "items": [{"description": "Website <design>", "quantity": "2", "unit_price": "125"}]},
        "payment_methods": [{"name": "PayPal", "details": "", "code": "https://paypal.example/nasrinai"}]})
    return json.dumps({"snapshot": create_snapshot(content).model_dump(mode="json"), "paid": paid, "balance": balance})


def pictures(job: Job) -> list[EmailMessage]:
    [(_, _, raw)] = job.smtp
    return [part for part in message_from_bytes(raw, policy=policy.default).walk() if isinstance(part, EmailMessage) and part.get_content_type() == "image/png"]


def parts(job: Job) -> tuple[str, str]:
    [(_, _, raw)] = job.smtp
    message = message_from_bytes(raw, policy=policy.default)
    assert isinstance(message, EmailMessage)
    html, text = message.get_body(("html",)), message.get_body(("plain",))
    assert html is not None and text is not None
    return html.get_content(), text.get_content().replace("\r\n", "\n")


def test_a_reminder_carries_the_saved_invoice_between_the_words_and_the_button(job: Job) -> None:
    item = job.add()
    job.invoice = saved_invoice("100.0000", "150.0000")
    assert run() == {"handled": 1, "sent": 1}
    [(asked, lease), again] = job.invoices
    assert again == (asked, lease)
    assert asked == item and isinstance(lease, UUID)
    html, text = parts(job)
    for part in (html, text):
        body = part[part.index("due text"):]  # after the line a mail app shows in its list
        assert body.index("2 × 125.00") < body.index("Balance due") < body.index("Choose when to pay") < body.index("Pay with PayPal")
        for said in ("2 × 125.00", "PHP 250.00", "-PHP 100.00", "PHP 150.00", "Dirk", "Jan 10, 2027", "https://paypal.example/nasrinai"):
            assert said in part, said
        assert "Invoice EST-22: PHP 224.00" not in part
    assert "Website &lt;design&gt;" in html and "NasrinAI &lt;Software&gt; Development" in html and "<design>" not in html
    assert f"background:{STANDARD.fill}" in html.split("Choose when to pay")[0].rsplit("<a ", 1)[1], "the client's choice stays the one filled button"
    assert "background:#FFFFFF" in html.split("Pay with PayPal")[0].rsplit("<a ", 1)[1]
    assert "The code to scan" not in html
    assert [picture.get("Content-ID") for picture in pictures(job)] == ["<pay-1>"]


@pytest.mark.parametrize("invoice", [None, psycopg.OperationalError("down"), "{}", '{"snapshot": {"version": 1}, "paid": "0", "balance": "1"}', "not json",
                                     '{"settled": "archived"}', '{"settled": "paid", "more": 1}'])
def test_no_reminder_goes_out_when_the_invoice_cannot_be_read(job: Job, invoice: str | None | Exception) -> None:
    item = job.add()
    job.invoice = invoice
    assert run() == {"handled": 1, "sent": 0}
    assert job.decided == [(item, "check_failed")] and not job.finished
    assert not job.reads and not job.posts and not job.smtp


@pytest.mark.parametrize(("invoice", "decision"), [
    ('{"settled":"paid"}', "paid"), (saved_invoice("20", "230"), "check_failed"),
])
def test_payment_during_mailbox_lookup_stops_stale_reminder(job: Job, invoice: str, decision: str) -> None:
    item = job.add("gmail")
    job.after_read = invoice
    assert run() == {"handled": 1, "sent": 0}
    assert job.decided == [(item, decision)] and not job.posts and not job.finished


@pytest.mark.parametrize("provider", ["gmail", "outlook"])
def test_changed_mailbox_during_renewal_stops_follow_up(job: Job, provider: str) -> None:
    item = job.add(provider, minutes=1)
    job.keep_renewal = False
    assert run() == {"handled": 1, "sent": 0}
    assert job.decided == [(item, "check_failed")] and not job.reads and not job.posts


@pytest.mark.parametrize(("paid", "balance"), [("1", "250"), ("-1", "251"), ("0.001", "249.999"), ("NaN", "250")])
def test_invalid_payment_is_never_mailed(job: Job, paid: str, balance: str) -> None:
    item = job.add()
    job.invoice = saved_invoice(paid, balance)
    assert run() == {"handled": 1, "sent": 0}
    assert job.decided == [(item, "check_failed")] and not job.reads and not job.smtp


def test_no_reminder_goes_out_for_an_invoice_the_person_recorded_as_paid(job: Job) -> None:
    item = job.add()
    job.invoice = '{"settled": "paid"}'
    assert run() == {"handled": 1, "sent": 0}
    assert job.decided == [(item, "paid")] and job.finished == [] and job.smtp == [] and job.posts == []
    assert job.reads == [], "the client's emails are not read for a reminder that will not go out"


def test_an_invoice_whose_stored_total_does_not_add_up_is_never_shown(job: Job) -> None:
    job.add()
    job.invoice = saved_invoice().replace('"total": "250.00"', '"total": "2.50"')
    run()
    assert not job.smtp and not job.reads and not job.finished


@pytest.mark.parametrize(("text", "outcome"), [
    ("Can I have an extension please?", "more_time"), ("I paid this yesterday.", "paid"), ("The amount is wrong.", "question"),
    ("Please stop emailing me.", "stop"), ("Hmm, the invoice.", "unclear")])
def test_what_the_client_wrote_decides(job: Job, text: str, outcome: str) -> None:
    item = job.add()
    job.reading = wrote(text)
    assert run() == {"handled": 1, "sent": 0}
    assert job.decided == [(item, outcome)] and job.smtp == [] and job.finished == []


def test_too_many_emails_are_left_to_the_person(job: Job) -> None:
    item = job.add()
    job.reading = Reading([], complete=False)
    run()
    assert job.decided == [(item, "unclear")] and job.smtp == []


@pytest.mark.parametrize(("problem", "outcome"), [(ReadFailed("time"), "check_failed"), (ReadRefused("no"), "refused")])
def test_nothing_is_sent_when_the_check_did_not_finish(job: Job, problem: Exception, outcome: str) -> None:
    item = job.add()
    job.reading = problem
    run()
    assert job.decided == [(item, outcome)] and job.smtp == [] and job.finished == []


def test_pause_pressed_while_reading_wins(job: Job) -> None:
    job.add()
    job.allow = False
    assert run() == {"handled": 1, "sent": 0} and job.smtp == [] and job.finished == []


@pytest.mark.parametrize(("answer", "result"), [
    ("accepted", "sent"), ("refused", "refused"), ("bad_recipient", "bad_recipient"), ("later", "later"),
    ("unknown", "unknown"), (Unreachable("x"), "later"), (SignInRefused("x"), "reconnect")])
def test_what_the_mailbox_answered_is_recorded(job: Job, answer: str | Exception, result: str) -> None:
    item = job.add()
    job.smtp_answer = answer
    run()
    assert job.finished == [(item, result)] and len(job.smtp) == 1


def test_an_unexpected_failure_after_the_claim_is_unknown(job: Job) -> None:
    item = job.add()
    job.smtp_answer = RuntimeError("private detail")
    run()
    assert job.finished == [(item, "unknown")]


@pytest.mark.parametrize(("provider", "status", "host"), [("gmail", 200, "gmail.googleapis.com"), ("outlook", 202, "graph.microsoft.com")])
def test_google_and_microsoft_access_is_renewed_before_reading(job: Job, provider: str, status: int, host: str) -> None:
    item = job.add(provider, minutes=1)
    job.status = status
    run()
    [(_, new)] = job.renewed
    setup = mailbox_setup()
    assert setup is not None
    kept = unseal(setup.keys, job.box, new)
    assert isinstance(kept, OAuthAccess) and kept.access == "renewed-access" and READING[provider] in kept.scopes  # type: ignore[index]
    assert job.reads[0][1].access == "renewed-access" and job.finished == [(item, "sent")]
    [(url, body, headers)] = job.posts
    assert host in url and headers["Authorization"] == "Bearer renewed-access"
    if provider == "outlook":
        assert json.loads(body)["message"]["subject"].startswith("Re: ")


@pytest.mark.parametrize(("status", "outcome"), [(400, "refused"), (503, "check_failed")])
def test_access_that_cannot_be_renewed_stops_before_reading(job: Job, status: int, outcome: str) -> None:
    item = job.add("gmail", minutes=1)
    job.renewal = (status, {})
    run()
    assert job.decided == [(item, outcome)] and job.reads == [] and job.posts == []


def test_access_without_reading_or_that_cannot_be_opened_is_refused(job: Job) -> None:
    first, second = job.add("gmail", reading=False), job.add(credential=b"\x01" * 64)
    assert run() == {"handled": 2, "sent": 0}
    assert job.decided == [(first, "refused"), (second, "refused")] and job.reads == []


def test_one_broken_follow_up_does_not_stop_the_next(job: Job) -> None:
    first, second = job.add(wording={}), job.add()
    assert run() == {"handled": 2, "sent": 1}
    assert job.decided == [(first, "check_failed"), (second, "send")] and job.finished == [(second, "sent")]


def test_no_new_work_starts_after_the_time_is_up(job: Job, monkeypatch: pytest.MonkeyPatch) -> None:
    job.add()
    monkeypatch.setattr(follow_up_runner, "RUN_BUDGET_S", 0.0)
    assert run() == {"handled": 0, "sent": 0} and len(job.waiting) == 1


def test_nothing_private_is_logged(job: Job, caplog: pytest.LogCaptureFixture) -> None:
    job.add()
    job.reading = wrote("I paid this yesterday, my secret is 1234")
    with caplog.at_level("DEBUG"):
        run()
    assert not any(word in caplog.text for word in ("secret", CLIENT, ADDRESS, "EST-22", "224.00"))


def test_only_the_scheduler_can_start_it(job: Job, monkeypatch: pytest.MonkeyPatch) -> None:
    job.add()
    run(401, "mistaken")
    for name in ("VAYAD_FOLLOW_UPS_ENABLED", "CRON_SECRET"):
        with monkeypatch.context() as inner:
            inner.delenv(name)
            run(503)
    assert job.asked == []


def test_a_database_problem_is_reported_without_details(job: Job) -> None:
    job.failure = psycopg.OperationalError("private host detail")
    assert "private" not in run(503)["detail"]


def test_it_runs_every_fifteen_minutes() -> None:
    config = json.loads((Path(__file__).resolve().parents[3] / "vercel.json").read_text())
    assert [entry["schedule"] for entry in config["crons"] if entry["path"] == PATH] == ["*/15 * * * *"]
    assert config["functions"]["api/index.py"]["maxDuration"] == 60
