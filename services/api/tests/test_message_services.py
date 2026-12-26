"""The five message services, answered by a stand-in. No test opens a connection."""
import base64
import hmac
import json
from collections.abc import Callable
from hashlib import sha1, sha256
from typing import Any, Self
from urllib.parse import parse_qs, parse_qsl
from uuid import uuid4

import pytest

from services.api import channels
from services.api.channels import line, semaphore, telegram, twilio, whatsapp, wire
from services.api.channels.accounts import Access, Binding, seal, unseal
from services.api.channels.stop_words import meaning, says_stop
from services.api.channels.wire import Account, Call, NoAnswer, Notice, Refused, Reply, Sent
from services.api.mail import MailCredentialUnavailable
from services.api.mail_vault import MailCredentialKeys

BOT = telegram.TelegramAccess(token="123456789:" + "a" * 35)
WA = whatsapp.WhatsAppAccess(token="EAA" + "b" * 60, app_secret="c" * 32, phone_id="100200300400", template="vayad_invoice_reminder", language="en")
LINE = line.LineAccess(token="d" * 170, secret="e" * 32)
SEM = semaphore.SemaphoreAccess(key="f" * 32, sender="LUNA")
TW = twilio.TwilioAccess(account="AC" + "0" * 32, token="1" * 32, sender="+15005550006")
REPLIES = "https://vayad.example/api/v1/message-apps/in/1"


class Service:
    """Answers with what it was given, and keeps what it was asked."""

    def __init__(self, *answers: tuple[int, Any] | NoAnswer) -> None:
        self.answers, self.calls = list(answers), list[Call]()

    def __call__(self, call: Call) -> Reply:
        self.calls.append(call)
        answer = self.answers.pop(0)
        if isinstance(answer, NoAnswer):
            raise answer
        return Reply(answer[0], answer[1] if isinstance(answer[1], bytes) else json.dumps(answer[1]).encode())


def send(access: Access, service: Service, to: str = "+639000000001") -> Sent:
    match access:
        case telegram.TelegramAccess():
            return telegram.send(service, access, "777", "Hello")
        case whatsapp.WhatsAppAccess():
            return whatsapp.send(service, access, to, ("Dirk", "Luna Studio", "Invoice INV-1", "PHP 1.00", "Jan 5, 2027"))
        case line.LineAccess():
            return line.send(service, access, "U1", "Hello", "key-1")
        case semaphore.SemaphoreAccess():
            return semaphore.send(service, access, to, "Hello")
        case twilio.TwilioAccess():
            return twilio.send(service, access, to, "Hello")


@pytest.mark.parametrize("access", [BOT, WA, LINE, SEM, TW], ids=lambda access: access.provider)
@pytest.mark.parametrize(("answer", "result"), [
    (NoAnswer(sent=True), "unknown"),  # it may be out, so it is never tried again
    (NoAnswer(sent=False), "later"),
    ((429, {"parameters": {"retry_after": 9}}), "later"),
    ((500, b"oops"), "unknown"), ((503, {}), "unknown"), ((302, b""), "unknown"),
    ((200, b"not json"), "unknown"), ((200, b"[[["), "unknown"),
    ((401, {}), "reconnect"),
    ((400, {}), "refused"), ((400, b""), "refused"),
])
def test_silence_trouble_and_no_mean_the_same_everywhere(access: Access, answer: tuple[int, Any] | NoAnswer, result: str) -> None:
    if access.provider == "line" and isinstance(answer, tuple) and answer[0] == 200:
        result = "accepted"  # LINE's 200 is its yes. Its body only adds a number.
    service = Service(answer)
    assert send(access, service).result == result
    assert len(service.calls) == 1


@pytest.mark.parametrize(("access", "status", "answer", "sent"), [
    (BOT, 200, {"ok": True, "result": {"message_id": 12}}, Sent("accepted", "12")),
    (BOT, 200, {"ok": True, "result": {}}, Sent("unknown")),
    (BOT, 403, {"description": "Forbidden: bot was blocked by the user"}, Sent("blocked")),
    (BOT, 404, {"description": "Not Found"}, Sent("reconnect")),
    (BOT, 400, {"description": "Bad Request: chat not found"}, Sent("refused", reason="address")),
    (BOT, 400, {"description": "Bad Request: message is too long"}, Sent("refused", reason="text")),
    (WA, 200, {"messages": [{"id": "wamid.1"}]}, Sent("accepted", "wamid.1")),
    (WA, 200, {"messages": []}, Sent("unknown")),
    (WA, 400, {"error": {"code": 190}}, Sent("reconnect")),
    (WA, 200, {"contacts": [{"input": "+525512345678", "wa_id": "5215512345678"}], "messages": [{"id": "wamid.2"}]}, Sent("accepted", "wamid.2", known_as="+5215512345678")),
    (WA, 200, {"contacts": [{"wa_id": "<b>"}], "messages": [{"id": "wamid.2"}]}, Sent("accepted", "wamid.2")),
    (WA, 403, {"error": {"code": 200}}, Sent("reconnect")),
    (WA, 400, {"error": {"code": 131042}}, Sent("reconnect")),
    (WA, 400, {"error": {"code": 130429}}, Sent("later")),
    (WA, 400, {"error": {"code": 131026}}, Sent("refused", reason="address")),
    (WA, 404, {"error": {"code": 132001}}, Sent("refused", reason="text")),
    (LINE, 200, {"sentMessages": [{"id": "461"}]}, Sent("accepted", "461")),
    (LINE, 409, {"sentMessages": [{"id": "461"}]}, Sent("accepted", "461")),
    (LINE, 403, {}, Sent("reconnect")),
    (SEM, 200, [{"message_id": 5, "status": "Queued"}], Sent("accepted", "5")),
    (SEM, 200, [{"message_id": 5, "status": "Failed"}], Sent("refused", "5", "other")),
    (SEM, 200, {"number": ["The number format is invalid."]}, Sent("refused", reason="address")),
    (SEM, 200, {"message": ["The message field is required."]}, Sent("refused", reason="text")),
    (TW, 201, {"sid": "SM1", "status": "queued"}, Sent("accepted", "SM1")),
    (TW, 201, {"sid": "SM1", "status": "failed"}, Sent("refused", "SM1", "other")),
    (TW, 400, {"code": 21610}, Sent("stopped")),
    (TW, 400, {"code": 21211}, Sent("refused", reason="address")),
    (TW, 400, {"code": 21660}, Sent("reconnect")),
])
def test_what_each_service_answers(access: Access, status: int, answer: object, sent: Sent) -> None:
    assert send(access, Service((status, answer))) == sent


def test_each_request_is_the_one_its_manual_describes() -> None:
    service = Service((200, {"ok": True, "result": {"message_id": 1}}))
    telegram.send(service, BOT, "777", "Hello")
    assert service.calls[0].url == f"https://api.telegram.org/bot{BOT.token}/sendMessage"
    assert json.loads(service.calls[0].body or b"") == {"chat_id": 777, "text": "Hello", "link_preview_options": {"is_disabled": True}}

    service = Service((200, {"messages": [{"id": "1"}]}))
    send(WA, service)
    body = json.loads(service.calls[0].body or b"")
    assert service.calls[0].url == "https://graph.facebook.com/v27.0/100200300400/messages"
    assert body["to"] == "639000000001" and body["type"] == "template" and body["template"]["name"] == "vayad_invoice_reminder"
    assert [value["text"] for value in body["template"]["components"][0]["parameters"]] == ["Dirk", "Luna Studio", "Invoice INV-1", "PHP 1.00", "Jan 5, 2027"]

    service = Service((200, {}))
    line.send(service, LINE, "U1", "Hello", "0b1f")
    assert service.calls[0].headers["X-Line-Retry-Key"] == "0b1f"

    service = Service((200, [{"message_id": 5, "status": "Queued"}]))
    semaphore.send(service, SEM, "+639000000001", "Hello")
    assert parse_qs((service.calls[0].body or b"").decode()) == {"apikey": [SEM.key], "number": ["639000000001"], "message": ["Hello"], "sendername": ["LUNA"]}
    assert semaphore.send(Service(), SEM, "+15005550006", "Hello") == Sent("refused", reason="address")  # nothing was asked

    service = Service((201, {"sid": "SM1"}))
    twilio.send(service, TW.model_copy(update={"sender": "MG" + "2" * 32}), "+15005550001", "Hello")
    assert parse_qs((service.calls[0].body or b"").decode())["MessagingServiceSid"] == ["MG" + "2" * 32]


def test_connecting_reads_who_the_account_is_and_changes_nothing() -> None:
    me = (200, {"ok": True, "result": {"first_name": "Luna  reminders", "username": "luna_bot"}})
    service = Service(me, (200, {"ok": True, "result": {"url": ""}}))
    assert telegram.check(service, BOT, REPLIES) == Account("Luna reminders", "@luna_bot")
    assert [call.method for call in service.calls] == ["GET", "GET"]
    assert telegram.check(Service(me, (200, {"ok": True, "result": {"url": REPLIES}})), BOT, REPLIES).address == "@luna_bot"
    with pytest.raises(Refused, match="another service"):
        telegram.check(Service(me, (200, {"ok": True, "result": {"url": "https://shop.example/hook"}})), BOT, REPLIES)

    service = Service((200, {"display_phone_number": "+63 900 000 0009", "verified_name": "Luna Studio"}))
    assert whatsapp.check(service, WA) == Account("Luna Studio", "100200300400", {"number": "+63 900 000 0009", "template": "vayad_invoice_reminder", "language": "en"})
    assert hmac.new(b"c" * 32, WA.token.encode(), sha256).hexdigest() in service.calls[0].url and WA.token not in service.calls[0].url
    with pytest.raises(Refused, match="app secret"):
        whatsapp.check(Service((400, {"error": {"code": 100, "message": "Invalid appsecret_proof provided in the API argument"}})), WA)

    assert line.check(Service((200, {"displayName": "Luna", "basicId": "@123abcde", "userId": "U9"})), LINE) == Account("Luna", "@123abcde", {"user": "U9"})
    names = [{"name": "OTHER", "status": "Active"}, {"name": "Luna", "status": "Active"}]
    assert semaphore.check(Service((200, names)), SEM) == Account("Luna", "Luna")
    with pytest.raises(Refused, match="no sender name"):
        semaphore.check(Service((200, [])), SEM)
    with pytest.raises(Refused, match="haven’t approved"):
        semaphore.check(Service((200, [{"name": "LUNA", "status": "Pending"}])), SEM)
    assert twilio.check(Service((200, {"sid": TW.account, "status": "active", "friendly_name": "Luna"})), TW) == Account("+15005550006", "+15005550006")
    with pytest.raises(Refused, match="isn’t active"):
        twilio.check(Service((200, {"sid": TW.account, "status": "suspended"})), TW)


CHECKS: dict[str, Callable[[Service], Account]] = {
    "telegram": lambda service: telegram.check(service, BOT, REPLIES), "whatsapp": lambda service: whatsapp.check(service, WA),
    "line": lambda service: line.check(service, LINE), "semaphore": lambda service: semaphore.check(service, SEM), "twilio": lambda service: twilio.check(service, TW),
}


@pytest.mark.parametrize("provider", CHECKS)
@pytest.mark.parametrize("answer", [(401, {}), (404, {}), (200, b"<html>"), (500, {}), (429, {}), NoAnswer(sent=True)])
def test_an_account_that_cannot_be_checked_is_not_connected(provider: str, answer: tuple[int, Any] | NoAnswer) -> None:
    with pytest.raises(Refused) as why:
        CHECKS[provider](Service(answer))
    assert "again" in str(why.value) and "a" * 35 not in str(why.value)


# ---- What services tell Vayad ----

def test_a_telegram_notice() -> None:
    chat = {"chat": {"id": 777, "type": "private"}}
    def said(text: str, **chat_of: object) -> list[Notice]:
        return telegram.notices({"update_id": 5, "message": {**(chat_of or chat), "text": text}})
    assert said("/start " + "x" * 32) == [Notice("5", "start", "777", "x" * 32)]
    assert said("/start") == said("start") == [Notice("5", "again", "777")]
    assert said("STOP") == said("/stop") == [Notice("5", "stop", "777")]
    assert said("STOP", chat={"id": -9, "type": "group"}) == [Notice("5", "other")]
    assert telegram.notices({"update_id": 6, "my_chat_member": {**chat, "new_chat_member": {"status": "kicked"}}}) == [Notice("6", "blocked", "777")]
    assert telegram.notices({"update_id": 6, "my_chat_member": {**chat, "new_chat_member": {"status": "member"}}}) == [Notice("6", "other", "777")]
    assert telegram.notices({"update_id": "6"}) == telegram.notices([]) == telegram.notices(None) == []
    assert telegram.signed({telegram.SECRET_HEADER: "s"}, "s") and not telegram.signed({}, "s") and not telegram.signed({telegram.SECRET_HEADER: "é"}, "s")


def test_a_whatsapp_notice() -> None:
    value = {"metadata": {"phone_number_id": WA.phone_id}, "messages": [{"id": "m1", "from": "639000000001", "type": "text", "text": {"body": "Stop"}},
        {"id": "m2", "from": "639000000001", "type": "text", "text": {"body": "Thank you"}}, {"id": "m4", "from": "639000000001", "button": {"text": "START"}}, {"id": 3}], "statuses": [{"id": "m0", "status": "delivered"}, {"id": "m0", "status": "failed"}]}
    body = {"entry": [{"changes": [{"value": value}, {"value": {**value, "metadata": {"phone_number_id": "1"}}}]}]}
    assert whatsapp.notices(body, WA.phone_id) == [Notice("m1", "stop", "+639000000001"), Notice("m2", "other", "+639000000001"), Notice("m4", "again", "+639000000001"),
        Notice("m0:failed", "failed", reference="m0")]
    assert whatsapp.notices({"entry": {}}, WA.phone_id) == whatsapp.notices("x", WA.phone_id) == []
    raw = json.dumps(body).encode()
    good = "sha256=" + hmac.new(b"c" * 32, raw, sha256).hexdigest()
    assert whatsapp.signed({whatsapp.SIGNATURE_HEADER: good}, WA, raw)
    assert not whatsapp.signed({whatsapp.SIGNATURE_HEADER: good}, WA, raw + b" ") and not whatsapp.signed({}, WA, raw)


def test_a_line_notice() -> None:
    def event(kind: str, text: str = "", number: str = "e1", source: str = "user") -> dict[str, object]:
        return {"type": kind, "webhookEventId": number, "source": {"type": source, "userId": "U1"}, "message": {"type": "text", "text": text}}
    assert line.notices({"events": [event("message", " k7p2qx9m "), *(event("message", word) for word in ("หยุด", "Abmelden", "Afmelden", "CANCELAR")), event("message", "standard"), event("unfollow"), event("follow"), event("message", "Start"), event("message", "stop", source="group")]}) == [
        Notice("e1", "start", "U1", "K7P2QX9M"), *[Notice("e1", "stop", "U1")] * 4, Notice("e1", "other", "U1"), Notice("e1", "blocked", "U1"), Notice("e1", "other", "U1"), Notice("e1", "again", "U1")]
    assert line.notices({"events": []}) == line.notices({}) == []
    good = base64.b64encode(hmac.new(b"e" * 32, b"{}", sha256).digest()).decode()
    assert line.signed({line.SIGNATURE_HEADER: good}, LINE, b"{}") and not line.signed({line.SIGNATURE_HEADER: good}, LINE, b"{ }")


def test_a_twilio_notice() -> None:
    form = parse_qsl("From=%2B15005550001&Body=stop&MessageSid=SM9&OptOutType=STOP")
    assert twilio.notices(form) == [Notice("SM9", "stop", "+15005550001")]
    assert twilio.notices([("From", "+1"), ("MessageSid", "SM9"), ("Body", "Thanks")]) == [Notice("SM9", "other", "+1")] and twilio.notices([]) == []
    for more in ({"Body": "START"}, {"Body": "Yes", "OptOutType": "START"}):
        assert twilio.notices([("From", "+1"), ("MessageSid", "SM9"), *more.items()]) == [Notice("SM9", "again", "+1")]
    told = REPLIES + "".join(name + value for name, value in sorted(form))
    good = base64.b64encode(hmac.new(b"1" * 32, told.encode(), sha1).digest()).decode()
    assert twilio.signed({twilio.SIGNATURE_HEADER: good}, TW, REPLIES, form)
    assert not twilio.signed({twilio.SIGNATURE_HEADER: good}, TW, REPLIES + "?", form)
    assert not twilio.signed({twilio.SIGNATURE_HEADER: good, twilio.NEWER_SIGNATURE_HEADER: "x"}, TW, REPLIES, form)


@pytest.mark.parametrize("text", ["STOP", "Stop.", "stop please", "Please STOP", "/stop", "Unsubscribe", "opt-out", "END", "Cancel", "quit!", "Tigil na po", "HUNONG",
                                  "หยุด", "توقف", "बंद", "停止", "중지", "Стоп!", "dừng", "Arrêter", "Don’t message me again", "ｓｔｏｐ", "please stop texting me",
                                  "I want you to stop now please", "no more messages", "leave me alone", "Paki tigil po ang pag text", "huwag niyo na ako itext", "Don’t text me",
                                  "Please stop sending me these"])
def test_words_that_stop(text: str) -> None:
    assert says_stop(text)


@pytest.mark.parametrize("text", ["", "…", "Thanks", "Fine", "I will pay by the end of the month", "Please cancel the second order and send a new invoice",
                                  "Bayad na po", "Can I stop by tomorrow with the money?", "Basta bukas na", "1", "Huwag po kayo mag-alala, nagtext na ako sa bangko"])
def test_words_that_do_not(text: str) -> None:
    assert meaning(text) == "other"


@pytest.mark.parametrize("text", ["If this does not stop I will talk to your manager about it", "Hello, I think we should stop with this for now", "お支払いの連絡を停止してください"])
def test_an_unclear_message_with_stop_in_it_pauses(text: str) -> None:
    assert meaning(text) == "unsure"


# ---- Access, switches and the connection itself ----

@pytest.mark.parametrize("access", [BOT, WA, LINE, SEM, TW], ids=lambda access: access.provider)
def test_access_is_sealed_for_one_account(access: Access) -> None:
    keys = MailCredentialKeys(2, {1: b"a" * 32, 2: b"b" * 32})
    mine = Binding(uuid4(), uuid4(), access.provider)
    envelope = seal(keys, mine, access)
    assert unseal(keys, mine, envelope) == access and b"provider" not in envelope and repr(access).count("token=") == 0
    for other in (Binding(uuid4(), mine.account, access.provider), Binding(mine.owner, uuid4(), access.provider)):
        with pytest.raises(MailCredentialUnavailable):
            unseal(keys, other, envelope)
    with pytest.raises(MailCredentialUnavailable):
        unseal(keys, mine, envelope[:-1])


def test_nothing_is_on_until_both_switches_are(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in ("VAYAD_MESSAGES_ENABLED", *channels.SWITCHES.values()):
        monkeypatch.delenv(name, raising=False)
    assert channels.providers_on() == ()
    monkeypatch.setenv("VAYAD_TELEGRAM_ENABLED", "1")
    monkeypatch.setenv("VAYAD_TWILIO_ENABLED", "true")  # only 1 counts
    assert channels.providers_on() == ()
    monkeypatch.setenv("VAYAD_MESSAGES_ENABLED", "1")
    assert channels.providers_on() == ("telegram",)
    assert channels.channel_ready("email") and channels.channel_ready("telegram", ["telegram"])
    assert not channels.channel_ready("telegram") and not channels.channel_ready("sms", ["sms"]) and not channels.channel_ready("viber", ["viber"])


class Connection:
    """Stands in for http.client's connection."""

    fail: str = ""
    answer: tuple[int, bytes] = (200, b"{}")
    asked: tuple[str, str] = ("", "")

    def __init__(self, host: str, **settings: Any) -> None:
        assert host in wire.HOSTS and settings["timeout"] == 5 and settings["context"].check_hostname

    def connect(self) -> None:
        if self.fail == "connect":
            raise OSError("bot123:secret")

    def request(self, method: str, path: str, body: bytes | None, headers: dict[str, str]) -> None:
        type(self).asked = (method, path)

    def getresponse(self) -> Connection:
        if self.fail == "answer":
            raise TimeoutError("bot123:secret")
        self.status = self.answer[0]
        return self

    def read(self, size: int) -> bytes:
        return self.answer[1][:size]

    def close(self) -> None: ...
    def __enter__(self) -> Self: return self
    def __exit__(self, *_: object) -> None: ...


def test_the_connection_is_bounded_and_says_nothing(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(wire, "HTTPSConnection", Connection)
    call = Call("GET", "https://api.telegram.org/bot123:secret/getMe?a=1")
    assert "secret" not in repr(call) and wire.https(call) == Reply(200, b"{}") and Connection.asked == ("GET", "/bot123:secret/getMe?a=1")
    monkeypatch.setattr(Connection, "answer", (200, b"x" * 70_000))
    assert wire.https(call).body == b""
    for fail, sent in (("connect", False), ("answer", True)):
        monkeypatch.setattr(Connection, "fail", fail)
        with pytest.raises(NoAnswer) as lost:
            wire.https(call)
        assert lost.value.sent is sent and "secret" not in str(lost.value) and lost.value.__suppress_context__
    for url in ("http://api.telegram.org/x", "https://api.telegram.org.example/x", "https://api.telegram.org:8443/x", "https://me@api.telegram.org/x", "https://127.0.0.1/x"):
        with pytest.raises(ValueError, match="approved"):
            wire.https(Call("GET", url))
    with pytest.raises(ValueError, match="too large"):
        wire.https(Call("POST", "https://api.line.me/v2", body=b"x" * 40_000))
