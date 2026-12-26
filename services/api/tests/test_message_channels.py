"""Asking a client, and turning "Send for me" on for exactly what was shown."""
from __future__ import annotations

from datetime import timedelta
from typing import Any

import pytest

from services.api.channels.words import WORDING
from services.api.message_channels import NOT_ASKED
from services.api.tests.message_fixtures import AT, MESSAGE_ENV, PLAN, Answers, account, agreement
from services.api.tests.test_client_profiles import CLIENT, TODAY, Database, db
from services.api.tests.test_message_plans import plan as listed
from services.api.tests.test_message_plans import step as planned

__all__ = ["db"]
PATH = "/api/v1/message-apps"
SEEN = "ab" * 32


@pytest.fixture
def tables(db: Database, monkeypatch: pytest.MonkeyPatch) -> Answers:
    for name, value in MESSAGE_ENV.items():
        monkeypatch.setenv(name, value)
    return Answers(db)


def ways(db: Database) -> dict[str, dict[str, Any]]:
    reply = db.call("GET", f"{PATH}/clients/{CLIENT}")
    assert reply.status_code == 200, reply.text
    return {way["way"]: way for way in reply.json()["ways"]}


def states(db: Database) -> list[str]:
    return [way["state"] for way in ways(db).values()]


def step(position: int, days: int = 0, channel: str = "telegram", words: str = "Hi Dirk, a friendly reminder.") -> dict[str, Any]:
    return {"position": position, "send_on": str(TODAY + timedelta(days=days)), "channel": channel, "words": words}


def page(*steps: dict[str, Any], **values: Any) -> dict[str, Any]:
    found = {"seen": SEEN, "balance": "1200.0000", "status": "active", "opted_out": False, "ways": [agreement("telegram")], "reachable": {"telegram": "telegram"},
             "on": None, "results": [], "open": [one["position"] for one in steps]} | values
    return found | {"facts": {
        "wording": WORDING, "client_id": CLIENT, "client": "Dirk", "phone": "+639000000001", "title": "", "number": "INV-0103", "currency": "PHP", "total": "1200.0000",
        "due_date": str(TODAY), "business": "NasrinAI Software Development", "bank": "", "account_name": "", "account_number": "", "methods": [],
        "steps": list(steps), "accounts": {"telegram": {"provider": "telegram", "name": "Luna", "address": "@luna_bot", "details": {}},
                                          "sms": {"provider": "semaphore", "name": "LUNA", "address": "LUNA", "details": {}}}} | values.get("facts", {})}


def plan(db: Database, tables: Answers, *steps: dict[str, Any], **values: Any) -> dict[str, Any]:
    tables.accounts = tables.accounts or [account("telegram")]
    db.answers["read_message_sending"] = page(*steps, **values)
    reply = db.call("GET", f"{PATH}/plans/{PLAN}")
    assert reply.status_code == 200, reply.text
    found: dict[str, Any] = reply.json()
    return found


def test_the_first_thing_in_the_way_is_told(db: Database, tables: Answers, monkeypatch: pytest.MonkeyPatch) -> None:
    client = tables.client
    assert client is not None
    assert states(db) == ["connect"] * 4
    tables.accounts = [account("telegram"), account("whatsapp", refused=True), account("line", waiting=True), account("sms")]
    assert states(db) == ["ask", "reconnect", "waiting", "ask"]
    client["ways"] = [agreement("telegram"), agreement("sms", "asked")]
    assert states(db) == ["agreed", "reconnect", "waiting", "asked"]
    client["phone"] = "+4915100000000"
    assert states(db)[3] == "abroad"
    client["phone"] = ""
    assert states(db)[3] == "phone"
    client["phone"] = "+919000000001"
    assert states(db) == ["country", "reconnect", "waiting", "country"]
    client |= {"phone": "+639000000001", "opted_out": True}
    assert states(db)[0] == "stopped"
    client |= {"opted_out": False, "ways": [agreement("telegram", "stopped"), agreement("sms", "agreed", current=False)]}
    assert states(db)[0] == "stopped" and states(db)[3] == "ask"  # another sender or number needs a new yes
    monkeypatch.delenv("VAYAD_TELEGRAM_ENABLED")
    assert states(db)[0] == "off"
    monkeypatch.delenv("VAYAD_MESSAGES_ENABLED")
    assert states(db) == ["off"] * 4


def test_the_link_opens_the_clients_own_page(db: Database, tables: Answers) -> None:
    tables.accounts, tables.rows["ask_message_client"] = [account("telegram")], ("saved", "x")
    assert tables.client is not None
    assert ways(db)["telegram"]["link"] is None
    tables.client["ways"] = [agreement("telegram", "asked")]
    reply = db.call("POST", f"{PATH}/clients/{CLIENT}/telegram", {})
    assert reply.status_code == 200, reply.text
    way = reply.json()["ways"][0]
    base, _, token = way["link"].partition("/#reminders/")
    assert base == "https://vayad.example" and len(token) == 43 and way["state"] == "asked" and way["since"].startswith("2026-12-20")
    client, asked, new, digest = tables.called("ask_message_client")[0]
    assert (str(client), asked, len(digest)) == (CLIENT, "telegram", 32) and token.encode() not in digest and str(new) != agreement("telegram")["id"]
    tables.client["ways"] = [agreement("telegram", "stopped")]
    assert (ways(db)["telegram"]["state"], ways(db)["telegram"]["link"]) == ("stopped", None)  # it could only be used to say yes for them


@pytest.mark.parametrize(("answer", "status"), [("missing", 404), ("account", 409), ("business", 409), ("phone", 409), ("country", 409), ("stopped", 409)])
def test_why_a_client_cannot_be_asked(db: Database, tables: Answers, answer: str, status: int) -> None:
    tables.rows["ask_message_client"] = (answer, None)
    reply = db.call("POST", f"{PATH}/clients/{CLIENT}/telegram", {})
    assert reply.status_code == status and reply.json()["detail"] == NOT_ASKED[answer][1]


def test_nobody_is_asked_while_the_way_is_off_or_the_number_is_out_of_reach(db: Database, tables: Answers, monkeypatch: pytest.MonkeyPatch) -> None:
    tables.accounts = [account("sms")]
    assert tables.client is not None
    tables.client["phone"] = "+4915100000000"
    assert db.call("POST", f"{PATH}/clients/{CLIENT}/sms", {}).status_code == 409
    monkeypatch.delenv("VAYAD_MESSAGES_ENABLED")
    assert db.call("POST", f"{PATH}/clients/{CLIENT}/telegram", {}).status_code == 503 and tables.called("ask_message_client") == []
    tables.client = None
    assert db.call("GET", f"{PATH}/clients/{CLIENT}").status_code == 404


def test_every_text_is_shown_the_way_the_client_reads_it(db: Database, tables: Answers) -> None:
    found = plan(db, tables, step(1), step(2, 7, "viber"), step(3, 14, "sms"))
    assert (found["state"], found["seen"], found["label"], found["amount"], found["client"]) == ("off", SEEN, "Invoice INV-0103", "PHP 1,200.00", "Dirk")
    first, second, third = found["messages"]
    assert (first["by"], first["why"], first["sms_parts"]) == ("vayad", None, None) and first["text"].endswith("Reply STOP to stop these reminders.")
    assert (second["by"], second["why"]) == ("you", "other_app") and "STOP" not in second["text"]
    assert (third["by"], third["why"], third["sms_parts"]) == ("you", "connect", None)


def test_an_sms_shows_what_the_network_counts(db: Database, tables: Answers) -> None:
    tables.accounts = [account("sms")]
    both = {"ways": [agreement("sms")], "reachable": {"sms": "semaphore"}}
    [message] = plan(db, tables, step(1, 0, "sms"), **both)["messages"]
    assert (message["by"], message["sms_parts"]) == ("vayad", 2) and message["text"].startswith("NasrinAI Software Development\n\n")
    later = plan(db, tables, step(1, 0, "sms"), step(2, 7, "sms"), step(3, 14, "sms", "Pay at pay.example.com"), on={"approved_at": AT, "positions": [1], "current": True}, **both)["messages"]
    assert [(one["why"], one["sms_parts"]) for one in later] == [(None, 2), ("new", 2), ("link", None)]
    [message] = plan(db, tables, step(1, 0, "sms", "Pay at pay.example.com"), **both)["messages"]
    assert (message["by"], message["why"], message["sms_parts"]) == ("you", "link", None)


@pytest.mark.parametrize(("values", "why"), [
    ({"ways": [], "reachable": {}}, "ask"), ({"ways": [agreement("telegram", "asked")], "reachable": {}}, "asked"), ({"ways": [agreement("telegram", "stopped")], "reachable": {}}, "stopped"),
    ({"reachable": {}}, "asked"), ({"opted_out": True}, "stopped"), ({"facts": {"business": ""}}, "business"), ({"facts": {"phone": "+919000000001"}}, "country")])
def test_who_sends_a_reminder_and_why(db: Database, tables: Answers, values: dict[str, Any], why: str) -> None:
    [message] = plan(db, tables, step(1), **values)["messages"]
    assert (message["by"], message["why"]) == ("you", why)


def test_a_reminder_whose_day_is_over_stays_with_the_person(db: Database, tables: Answers) -> None:
    messages = plan(db, tables, step(1, -5), step(2, 3))["messages"]
    assert [(message["by"], message["why"]) for message in messages] == [("you", "past"), ("vayad", None)]


def approve(db: Database, positions: list[int], seen: str = SEEN) -> Any:
    return db.call("POST", f"{PATH}/plans/{PLAN}", {"seen": seen, "positions": positions})


def test_send_for_me_is_turned_on_for_exactly_what_was_shown(db: Database, tables: Answers) -> None:
    plan(db, tables, step(1), step(2, 7), step(3, 14, "viber"))
    db.answers["approve_message_sending"] = "on"
    assert approve(db, [2, 1]).status_code == 200
    [(which, seen, positions, wording)] = tables.called("approve_message_sending")
    assert (str(which), seen.hex(), positions, wording) == (PLAN, SEEN, [1, 2], WORDING)


@pytest.mark.parametrize(("positions", "seen"), [([1], "cd" * 32), ([1, 3], SEEN), ([3], SEEN), ([9], SEEN)])
def test_anything_else_is_shown_again_first(db: Database, tables: Answers, positions: list[int], seen: str) -> None:
    plan(db, tables, step(1), step(3, 14, "viber"))
    reply = approve(db, positions, seen)
    assert reply.status_code == 409 and reply.json()["detail"] == "This changed. Check it again" and tables.called("approve_message_sending") == []


@pytest.mark.parametrize(("answer", "status"), [("missing", 404), ("client", 409), ("changed", 409), ("agreement", 409)])
def test_the_database_has_the_last_word(db: Database, tables: Answers, answer: str, status: int) -> None:
    plan(db, tables, step(1))
    db.answers["approve_message_sending"] = answer
    assert approve(db, [1]).status_code == status


def test_a_change_after_the_approval_is_shown(db: Database, tables: Answers) -> None:
    on = {"approved_at": AT, "positions": [1], "current": True}
    both = plan(db, tables, step(1), step(2, 7), on=on)
    assert both["state"] == "on" and [message["why"] for message in both["messages"]] == [None, "new"]
    assert both["messages"][1]["text"].endswith("Reply STOP to stop these reminders.")  # exactly what a yes would send
    assert plan(db, tables, step(1), on=on | {"current": False})["state"] == "changed"
    done = plan(db, tables, step(1), on=on, open=[], results=[{"position": 1, "channel": "telegram", "status": "unknown", "reason": None, "at": AT}])["messages"][0]
    assert (done["result"], done["open"]) == ("unknown", False) and approve(db, [1]).status_code == 409


def test_turning_it_off_always_works(db: Database, tables: Answers, monkeypatch: pytest.MonkeyPatch) -> None:
    plan(db, tables, step(1))
    monkeypatch.delenv("VAYAD_MESSAGES_ENABLED")
    assert approve(db, [1]).status_code == 503
    db.answers["stop_message_sending"] = True
    reply = db.call("POST", f"{PATH}/plans/{PLAN}/stop", {})
    assert reply.status_code == 200 and reply.json()["messages"][0]["why"] == "off"
    db.answers["stop_message_sending"] = False
    assert db.call("POST", f"{PATH}/plans/{PLAN}/stop", {}).status_code == 404
    db.answers["read_message_sending"] = None
    assert db.call("GET", f"{PATH}/plans/{PLAN}").status_code == 404


def test_a_reminder_vayad_sends_is_not_ready_to_send(db: Database, tables: Answers, monkeypatch: pytest.MonkeyPatch) -> None:
    one = {"plan_id": PLAN, "position": 1, "wording": WORDING, "result": None, "provider": "telegram"}
    db.answers |= {"list_message_plans": [listed(planned(1, 0))], "list_message_sending": [one]}

    def read() -> tuple[Any, Any, Any]:
        [found] = db.call("GET", f"/api/v1/personal/messages?today={TODAY}").json()
        return found["ready"], found["steps"][0]["automatic"], found["steps"][0]["result"]

    assert read() == (None, True, None)
    db.answers["list_message_sending"] = [one | {"wording": "2020-01-01"}]  # approved with other words: the person sends it
    assert read() == (1, False, None)
    db.answers["list_message_sending"] = [one | {"result": "claimed", "wording": None}]
    assert read() == (None, False, "claimed")
    db.answers["list_message_sending"] = [one]
    monkeypatch.delenv("VAYAD_TELEGRAM_ENABLED")
    assert read() == (1, False, None)
    for name in MESSAGE_ENV:
        monkeypatch.delenv(name, raising=False)
    del db.answers["list_message_sending"]  # a database without these tables is never asked
    assert read() == (1, None, None)
