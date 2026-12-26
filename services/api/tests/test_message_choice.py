"""The client's page for reminders in an app, and what the services report about a client."""
from __future__ import annotations

import base64
import hmac
import json
import logging
from hashlib import sha1, sha256
from typing import Any
from urllib.parse import parse_qs, urlencode, urlsplit
from uuid import UUID

import psycopg
import pytest
from fastapi.testclient import TestClient
from starlette.datastructures import State

from services.api import public_pages
from services.api.channels.accounts import (
    Access,
    Binding,
    MessageSetup,
    message_setup,
    seal,
)
from services.api.channels.line import CODE, SIGNATURE_HEADER
from services.api.channels.semaphore import SemaphoreAccess
from services.api.channels.telegram import SECRET_HEADER, START
from services.api.channels.words import WORDING
from services.api.main import app
from services.api.message_choice import CLOSED, OFF, REASONS, _code
from services.api.tests.message_fixtures import ACCOUNT_IDS, MESSAGE_ENV, Job
from services.api.tests.test_message_services import BOT, LINE, SEM, TW, WA

TOKEN = "t" * 43
KEY = sha256(TOKEN.encode()).digest()
OWNER = UUID("11111111-1111-4111-8111-111111111111")
ACCOUNT = UUID(ACCOUNT_IDS["telegram"])


@pytest.fixture
def job(monkeypatch: pytest.MonkeyPatch) -> Job:
    for name, value in MESSAGE_ENV.items():
        monkeypatch.setenv(name, value)
    monkeypatch.setattr(app, "state", State({"jwt_config": None, "membership_resolver": None}))
    monkeypatch.setattr(public_pages, "door", public_pages.Door())
    return Job(monkeypatch)


def shown(**values: Any) -> tuple[dict[str, Any]]:
    return ({"channel": "telegram", "state": "asked", "business": "NasrinAI Software Development", "sender": "Luna reminders", "address": "@luna_bot", "details": {}, "number": "",
             "open": True} | values,)


def post(path: str, **body: object) -> Any:
    return TestClient(app, base_url="https://localhost").post(f"/api/v1/reminders/{path}", json={"token": TOKEN} | body)


# ---- The client's page ----

def test_opening_the_page_changes_nothing(job: Job) -> None:
    job.answers["read_message_agreement"] = shown(channel="whatsapp", address="100200300400", details={"number": "+63 900 000 0009", "template": "secret_name"}, number="+63 ••• 001")
    reply = post("lookup")
    assert reply.status_code == 200 and reply.json() == {
        "way": "whatsapp", "business": "NasrinAI Software Development", "sender": "Luna reminders", "address": "+63 900 000 0009", "number": "+63 ••• 001",
        "state": "asked", "open": True, "link": None, "code": None}
    assert job.calls == [("read_message_agreement", (KEY, ["telegram", "whatsapp", "line", "semaphore", "twilio"]))]


def test_a_yes_in_telegram_and_line_still_needs_the_chat(job: Job) -> None:
    job.answers |= {"read_message_agreement": shown(state="waiting"), "agree_messages": ("waiting",)}
    page = post("agree", time_zone="Asia/Manila").json()
    url = urlsplit(page["link"])
    [start] = parse_qs(url.query)["start"]
    [(key, zone, wording, code, on)] = job.called("agree_messages")
    assert (key, zone, wording, len(on)) == (KEY, "Asia/Manila", WORDING, 5)
    assert (url.netloc, url.path, page["code"]) == ("t.me", "/luna_bot", None) and START.fullmatch(f"/start {start}") and code == sha256(start.encode()).digest()

    job.answers["read_message_agreement"] = shown(state="waiting", channel="line", address="@123abcde")
    page = post("agree", time_zone="Asia/Manila").json()
    assert page["link"] == "https://line.me/R/ti/p/%40123abcde" and CODE.fullmatch(page["code"]) and job.called("agree_messages")[1][3] == sha256(page["code"].encode()).digest()
    assert post("lookup").json()["code"] is None  # only the tap itself shows it
    # A word that a client writes is never taken for a code.
    assert all(any(c.isdigit() for c in _code("line")) for _ in range(200)) and not CODE.fullmatch("STANDARD")


def test_a_yes_on_a_phone_number_is_complete(job: Job) -> None:
    job.answers |= {"read_message_agreement": shown(state="agreed", channel="sms", number="+63 ••• 001"), "agree_messages": ("agreed",)}
    page = post("agree", time_zone="Asia/Manila").json()
    assert (page["state"], page["link"], page["code"]) == ("agreed", None, None)


@pytest.mark.parametrize("answer", ["missing", "closed", "zone", "country", "elsewhere"])
def test_why_a_yes_is_not_possible(job: Job, answer: str) -> None:
    job.answers |= {"read_message_agreement": shown(), "agree_messages": (answer,)}
    reply = post("agree", time_zone="Asia/Manila")
    assert (reply.status_code, reply.json()["detail"]) == REASONS[answer]


@pytest.mark.parametrize(("way", "found", "number"), [
    ("sms", {"address": "+15005550006"}, "+15005550006"), ("whatsapp", {"address": "100200300400", "details": {"number": "+63 900 000 0009"}}, "+63 900 000 0009")])
def test_a_stop_from_a_phone_number_is_taken_back_from_that_number(job: Job, way: str, found: dict[str, Any], number: str) -> None:
    job.answers |= {"read_message_agreement": shown(channel=way, state="stopped", **found), "agree_messages": ("reply",)}
    reply = post("agree", time_zone="Asia/Manila")
    assert (reply.status_code, reply.json()["detail"]) == (409, f"Send START to {number} from your own phone to get these reminders again.")


def test_stopping_works_without_any_switch(job: Job, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("VAYAD_MESSAGES_ENABLED")
    job.answers |= {"read_message_agreement": shown(state="stopped", open=False, sender="", address=""), "stop_messages": (True,)}
    page = post("stop").json()
    assert (page["state"], page["open"]) == ("stopped", False) and job.called("stop_messages") == [(KEY,)] and job.called("read_message_agreement") == [(KEY, [])]


def test_a_link_nobody_knows_and_a_database_that_is_away(job: Job, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture) -> None:
    job.answers |= {"read_message_agreement": (None,), "stop_messages": (False,)}
    for path, more in (("lookup", {}), ("stop", {}), ("agree", {"time_zone": "Asia/Manila"})):
        reply = post(path, **more)
        assert reply.status_code == 404 and reply.json()["detail"] == CLOSED
    job.failure = psycopg.OperationalError("host secret.example")
    assert post("lookup").json() == {"detail": OFF} and "secret.example" not in caplog.text
    monkeypatch.delenv("VAYAD_MAIL_STATE_KEY")
    assert post("lookup").status_code == 503
    assert post("lookup", token="short").status_code == 422 and post("agree", time_zone="a b").status_code == 422


# ---- What the services report ----

def setup() -> MessageSetup:
    found = message_setup()
    assert found is not None
    return found


def connected(job: Job, access: Access) -> None:
    keep = seal(setup().keys, Binding(OWNER, ACCOUNT, access.provider), access)
    job.answers |= {"read_message_account": (OWNER, access.provider, keep), "hear_message": ({"answer": "heard"},)}


def send(body: bytes, headers: dict[str, str], account: object = ACCOUNT, kind: str = "application/json") -> Any:
    return TestClient(app, base_url="https://localhost").post(f"/api/v1/message-apps/in/{account}", content=body,
        headers=[(name.encode(), value.encode()) for name, value in (headers | {"content-type": kind}).items()])


def telegram_says(text: str, number: int = 7) -> bytes:
    return json.dumps({"update_id": number, "message": {"chat": {"id": 42, "type": "private"}, "text": text}}).encode()


def by_telegram() -> dict[str, str]:
    return {SECRET_HEADER: setup().secret(ACCOUNT)}


def test_pressing_start_joins_the_chat_and_is_confirmed(job: Job) -> None:
    connected(job, BOT)
    job.answers["hear_message"] = ({"answer": "agreed", "business": "NasrinAI Software Development"},)
    code = "c" * 32
    reply = send(telegram_says(f"/start {code}"), by_telegram())
    assert reply.json() == {"method": "sendMessage", "chat_id": 42, "text": "You’ll get your reminders from NasrinAI Software Development here. Reply STOP at any time to stop them."}
    assert job.called("hear_message") == [(ACCOUNT, sha256(b"telegram:7").digest(), "start", "42", sha256(code.encode()).digest(), "")]
    job.answers["hear_message"] = ({"answer": "unknown"},)
    assert send(telegram_says(f"/start {code}"), by_telegram()).json()["text"].startswith("This link is no longer open.")


def test_stop_ends_it_and_a_repeat_says_nothing(job: Job, caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.DEBUG)
    connected(job, BOT)
    job.answers["hear_message"] = ({"answer": "stopped"},)
    assert send(telegram_says("Stop!"), by_telegram()).json()["text"] == "Done. You won’t get reminders here any more. Send START to get them again."
    assert job.called("hear_message")[0][2:4] == ("stop", "42")
    job.answers["hear_message"] = ({"answer": "repeated"},)
    assert send(telegram_says("Stop!"), by_telegram()).json() == {}
    job.answers["hear_message"] = ({"answer": "agreed", "business": "NasrinAI Software Development"},)
    assert send(telegram_says("Start"), by_telegram()).json()["text"].startswith("You’ll get your reminders from NasrinAI")
    job.answers["hear_message"] = ({"answer": "elsewhere"},)
    assert send(telegram_says("/start " + "c" * 32), by_telegram()).json()["text"] == "You stopped these reminders from another chat. Send START there to get them again."
    job.answers["hear_message"] = ({"answer": "unknown"},)
    assert send(telegram_says("/start"), by_telegram()).json() == {}  # someone who found the bot by themselves
    job.answers["hear_message"] = ({"answer": "heard"},)
    assert send(telegram_says("My secret is banana"), by_telegram()).json() == {} and "banana" not in caplog.text + repr(job.calls)


def test_whatsapp_line_and_twilio_are_heard_with_their_own_signature(job: Job) -> None:
    connected(job, WA)
    body = json.dumps({"entry": [{"changes": [{"value": {"metadata": {"phone_number_id": WA.phone_id}, "messages": [{"id": "wamid.1", "from": "639000000001", "text": {"body": "STOP"}}],
                                                         "statuses": [{"id": "wamid.0", "status": "failed"}]}}]}]}).encode()
    assert send(body, {"X-Hub-Signature-256": "sha256=" + hmac.new(WA.app_secret.encode(), body, sha256).hexdigest()}).json() == {}
    assert [call[2:4] + (call[5],) for call in job.called("hear_message")] == [("stop", "+639000000001", ""), ("failed", "", "wamid.0")]

    connected(job, LINE)
    empty = b'{"destination":"x","events":[]}'  # LINE's own "Verify" button
    assert send(empty, {SIGNATURE_HEADER: base64.b64encode(hmac.new(LINE.secret.encode(), empty, sha256).digest()).decode()}).status_code == 200
    assert job.called("hear_message")[-1][2] == "other"

    connected(job, TW)
    form = {"MessageSid": "SM1", "From": "+639000000001", "Body": "unsubscribe", "Empty": ""}
    told = setup().replies(ACCOUNT) + "".join(name + form[name] for name in sorted(form))
    headers = {"X-Twilio-Signature": base64.b64encode(hmac.new(TW.token.encode(), told.encode(), sha1).digest()).decode()}
    reply = send(urlencode(form).encode(), headers, kind="application/x-www-form-urlencoded")
    assert reply.status_code == 200 and reply.text.endswith("<Response/>") and reply.headers["content-type"].startswith("text/xml")
    assert job.called("hear_message")[-1][2:4] == ("stop", "+639000000001")


@pytest.mark.parametrize("access", [BOT, WA, LINE, TW, SEM], ids=lambda access: access.provider)
def test_without_the_right_signature_nothing_is_heard(job: Job, access: Access) -> None:
    connected(job, access)
    body = telegram_says("STOP")
    wrong: list[dict[str, str]] = [
        {}, {SECRET_HEADER: "x" * 43}, {"X-Hub-Signature-256": "sha256=" + "0" * 64}, {SIGNATURE_HEADER: "AAAA"}, {"X-Twilio-Signature": "ÄÖ"},
        {"X-Hub-Signature-256": "sha256=" + hmac.new(b"another secret", body, sha256).hexdigest()}]
    if not isinstance(access, type(BOT)):
        wrong.append(by_telegram())
    for headers in wrong:
        assert send(body, headers).status_code == 401
    assert job.called("hear_message") == [] and isinstance(SEM, SemaphoreAccess)


def test_a_notice_is_bounded_and_belongs_to_one_account(job: Job) -> None:
    connected(job, BOT)
    assert send(b" " * (256 * 1024 + 1), by_telegram()).status_code == 413
    assert send(b"[" * 200_000, by_telegram()).status_code == 400 and send(b"{", by_telegram()).status_code == 400 and send(b"null", by_telegram()).status_code == 200
    assert send(telegram_says("STOP"), by_telegram(), kind="text/plain").status_code == 415
    job.answers["read_message_account"] = None
    assert send(telegram_says("STOP"), by_telegram()).status_code == 404 and send(b"{}", {}, "nobody").status_code == 422
    job.failure = psycopg.OperationalError("away")
    assert send(telegram_says("STOP"), by_telegram()).status_code == 503  # the service tries again later


def test_an_account_whose_access_cannot_be_opened_is_not_guessed(job: Job) -> None:
    connected(job, BOT)
    other = seal(setup().keys, Binding(UUID(int=9), ACCOUNT, "telegram"), BOT)
    job.answers["read_message_account"] = (OWNER, "telegram", other)
    assert send(telegram_says("STOP"), by_telegram()).status_code == 503


def test_whatsapp_asks_once_whether_the_address_is_right(job: Job) -> None:
    connected(job, WA)
    page = TestClient(app, base_url="https://localhost")

    def ask(code: str, **values: str) -> Any:
        return page.get(f"/api/v1/message-apps/in/{ACCOUNT}", params={"hub.mode": "subscribe", "hub.verify_token": code, "hub.challenge": "1158201444"} | values)

    right = setup().secret(ACCOUNT)
    assert ask(right).text == "1158201444" and ask(right).headers["content-type"].startswith("text/plain")
    assert ask("wrong").status_code == 403 and ask(right, **{"hub.challenge": "<script>"}).status_code == 403 and ask(right, **{"hub.mode": "x"}).status_code == 403
    connected(job, BOT)
    assert ask(right).status_code == 403
