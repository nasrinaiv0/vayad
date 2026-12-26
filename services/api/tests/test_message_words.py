import json
from decimal import Decimal
from pathlib import Path
from typing import Any

import pytest

from services.api.channels import words
from services.api.channels.words import Facts

CASES = json.loads((Path(__file__).resolve().parents[3] / "contracts/messages/cases.json").read_text())


def facts(**changes: Any) -> Facts:
    return Facts.model_validate({
        "wording": words.WORDING, "client_id": "1", "client": "Dirk", "phone": "+639000000001", "title": "", "number": "INV-0103", "currency": "PHP", "total": "1200.00",
        "due_date": "2027-01-05", "business": "NasrinAI Software Development", "bank": "", "account_name": "", "account_number": "", "methods": [], "steps": [], "accounts": {}, **changes})


@pytest.mark.parametrize("case", CASES["reminders"], ids=lambda case: case["why"])
def test_the_same_reminder_as_the_browser_writes(case: dict[str, Any]) -> None:
    given = case["reminder"]
    mine = facts(title=given["label"], number="", business=given["business"], currency=given["currency"], due_date=given["dueDate"], methods=given["payments"])
    assert words.reminder(given["words"], mine, Decimal(given["balance"])) == case["text"]


def test_a_chat_says_what_it_is_about_and_how_to_stop() -> None:
    assert words.chat_text("Hi Dirk,\n\na friendly reminder.", facts(bank="Example Bank", account_number="001 002"), Decimal(1200)) == (
        "Hi Dirk,\n\na friendly reminder.\n\nInvoice INV-0103: PHP 1,200.00, due Jan 5, 2027\n\nBank: Example Bank\nAccount no.: 001 002\n\n"
        "NasrinAI Software Development\n\nReply STOP to stop these reminders.")
    assert facts(title="Tax invoice").label == "Tax invoice INV-0103" and facts(number="").label == "Invoice"
    assert facts(methods=[{"name": "GCash", "details": "0900 000 0001"}, {"name": ""}, "x"], bank="Example Bank").payment() == "GCash\n0900 000 0001"


def test_whatsapp_gets_five_plain_values_and_nothing_a_client_wrote_can_fill_another() -> None:
    mine = facts(client="Dirk {{2}}\n\tJr", title="Tax   invoice")
    assert words.template_values(mine, Decimal("50.5")) == ("Dirk {{2}} Jr", "NasrinAI Software Development", "Tax invoice INV-0103", "PHP 50.50", "Jan 5, 2027")
    assert words.template_text(facts(), Decimal(1200)) == ("Hello Dirk, this is a reminder from NasrinAI Software Development. Invoice INV-0103 for PHP 1,200.00, "
        "due Jan 5, 2027, is still open. Reply STOP to stop these reminders.")
    assert "Hello Dirk {{2}} Jr, this is a reminder from NasrinAI" in words.template_text(mine, Decimal(1))


def test_an_sms_starts_with_who_it_is_from_and_has_no_payment_details() -> None:
    mine = facts(bank="Example Bank", account_number="001 002")
    text = words.text_for("semaphore", "A friendly reminder.", mine, Decimal(1200))
    assert text == ("NasrinAI Software Development\n\nA friendly reminder.\n\nInvoice INV-0103: PHP 1,200.00, due Jan 5, 2027\n\n"
        "To stop, tell NasrinAI Software Development or use your reminder page.")
    # Nobody can reply to a name, and Vayad doesn't know whether a Messaging Service has a number.
    for sender, ending in (("+15005550006", "Reply STOP to stop."), ("LUNA", "or use your reminder page."), ("MG" + "2" * 32, "or use your reminder page.")):
        with_sender = facts(accounts={"sms": {"provider": "twilio", "name": "Luna", "address": sender, "details": {}}})
        assert words.text_for("twilio", "Hi.", with_sender, Decimal(1)).endswith(ending)
    assert words.text_for("telegram", "Hi.", mine, Decimal(1)) == words.text_for("line", "Hi.", mine, Decimal(1))
    assert words.sms_parts("a" * 160) == 1 and words.sms_parts("a" * 161) == 2 and words.sms_parts("€" * 80) == 1 and words.sms_parts("€" * 81) == 2
    assert words.sms_parts("ñ" * 160) == 1 and words.sms_parts("’" * 70) == 1 and words.sms_parts("’" * 71) == 2


@pytest.mark.parametrize(("provider", "said", "changes", "stands_in_the_way"), [
    ("telegram", "Pay at https://pay.example.com or call 0900 000 0001", {}, None),
    ("telegram", "Hi", {"business": ""}, "business"),
    ("whatsapp", "Hi", {"client": " "}, "client_name"), ("whatsapp", "https://pay.example.com", {}, None),
    ("semaphore", "Hi", {}, None), ("semaphore", "Due 2027-01-05, PHP 1,200.00.", {}, None),
    ("semaphore", "Pay at pay.example.com", {}, "link"), ("twilio", "See www.example", {}, "link"), ("semaphore", "Call 0900 000 0001", {}, "link"),
    ("semaphore", "Hi", {"business": "Test Kitchen"}, "test"), ("twilio", "Hi", {"business": "Test Kitchen"}, None),
])
def test_what_stands_in_the_way_of_a_text(provider: Any, said: str, changes: dict[str, str], stands_in_the_way: str | None) -> None:
    assert words.problem(provider, said, facts(**changes)) == stands_in_the_way
