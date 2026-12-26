"""What a client reads when a reminder goes out by itself, for each way.

The words are the person's. The facts come from the invoice as it is at that moment. `reminderText` in the browser's
message.ts writes the same reminder for the person to send, and contracts/messages/cases.json holds the shared cases.
"""
from __future__ import annotations

import re
from collections.abc import Callable, Iterable
from datetime import date
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import ConfigDict, Field, TypeAdapter, ValidationError

from ..domain import StrictModel
from ..invoice_words import TITLE, amount_of, day_of
from ..invoicing import money
from ..market_data import MINOR_UNITS
from ..payment_methods import MAX_METHODS, PaymentMethod, methods_text
from . import Channel, Provider
from .twilio import can_answer

WORDING = "2026-12-26.2"
"""The version of everything below. Change it with the text, and every person is asked to approve again."""
TEMPLATE_NAME = "vayad_invoice_reminder"
TEMPLATE = ("Hello {{1}}, this is a reminder from {{2}}. {{3}} for {{4}}, due {{5}}, is still open. "
            "Reply STOP to stop these reminders.")
"""WhatsApp only delivers a text it approved before. The person copies this one into WhatsApp Manager."""
REPLY_STOP = "Reply STOP to stop these reminders."
LINK = re.compile(r"(?:https?://|www\.)\S|\b[a-z0-9-]+\.(?:com|net|org|ph|co|io|app|me|info|biz|link|ly)\b", re.IGNORECASE)
DAY = re.compile(r"\b\d{4}-\d{2}-\d{2}\b")
PHONE = re.compile(r"\+?\d(?:[ ().-]*\d){6,}")
GSM = frozenset("@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà")
GSM_TWICE = frozenset("^{}\\[~]|€")


class Step(StrictModel):
    position: int
    send_on: Annotated[date, Field(strict=False)]
    channel: Channel
    words: str


class Connected(StrictModel):
    provider: Provider
    name: str
    address: str
    details: dict[str, str]


class Facts(StrictModel):
    """One plan's reminders and everything that is said in them. The database takes the fingerprint of the same record."""

    model_config = ConfigDict(extra="ignore")

    wording: str
    client_id: Annotated[str, Field()] | None
    client: str | None
    phone: str | None
    title: str
    number: str
    currency: str
    total: Annotated[Decimal, Field(strict=False)]
    due_date: Annotated[date, Field(strict=False)]
    business: str
    bank: str
    account_name: str
    account_number: str
    methods: list[object]
    steps: list[Step]
    accounts: dict[str, Connected]

    @property
    def label(self) -> str:
        """The same name as on the invoice itself: "Invoice INV-0103", or the person's own title."""
        return " ".join(filter(None, (self.title or TITLE, self.number)))

    def amount(self, balance: Decimal) -> str:
        return f"{self.currency} {amount_of(str(money(balance, self.currency)), MINOR_UNITS[self.currency])}"

    def payment(self) -> str:
        """How this business is paid: its payment methods, or else the bank details of its profile."""
        methods = [method for method in map(_method, self.methods) if method is not None][:MAX_METHODS]
        if methods:
            return methods_text(methods)
        parts = (("Bank: ", self.bank), ("Account name: ", self.account_name), ("Account no.: ", self.account_number))
        return "\n".join(label + value.strip() for label, value in parts if value.strip())


_METHOD = TypeAdapter(PaymentMethod)


def _method(value: object) -> PaymentMethod | None:
    try:
        return _METHOD.validate_python(value)
    except ValidationError:
        return None  # an old or damaged one is left out, like on the invoice


def _joined(parts: Iterable[str]) -> str:
    return "\n\n".join(filter(None, (part.strip() for part in parts)))


def reminder(words: str, facts: Facts, balance: Decimal) -> str:
    """The reminder a person would send themselves."""
    line = f"{facts.label}: {facts.amount(balance)}, due {day_of(facts.due_date)}"
    return _joined((words, line, facts.payment(), facts.business))


def chat_text(words: str, facts: Facts, balance: Decimal) -> str:
    """Telegram and LINE, where a client can answer."""
    return _joined((reminder(words, facts, balance), REPLY_STOP))


def template_values(facts: Facts, balance: Decimal) -> tuple[str, str, str, str, str]:
    """WhatsApp doesn't take line breaks or long gaps in a value."""
    values = (facts.client or "", facts.business, facts.label, facts.amount(balance), day_of(facts.due_date))
    first, second, third, fourth, fifth = (" ".join(value.split())[:120] for value in values)
    return first, second, third, fourth, fifth


def template_text(facts: Facts, balance: Decimal) -> str:
    values = template_values(facts, balance)
    return re.sub(r"\{\{([1-5])\}\}", lambda found: values[int(found[1]) - 1], TEMPLATE)


def sms_text(words: str, facts: Facts, balance: Decimal, *, answers: bool) -> str:
    """Who it is from comes first. Payment details stay out: Philippine networks block numbers and links."""
    stop = "Reply STOP to stop." if answers else f"To stop, tell {facts.business} or use your reminder page."
    return _joined((facts.business, words, f"{facts.label}: {facts.amount(balance)}, due {day_of(facts.due_date)}", stop))


def sms_parts(text: str) -> int:
    """How many text messages the network counts, because the business pays for each."""
    if set(text) <= GSM | GSM_TWICE:
        length, one, more = sum(2 if c in GSM_TWICE else 1 for c in text), 160, 153
    else:
        length, one, more = len(text.encode("utf-16-le")) // 2, 70, 67
    return 1 if length <= one else -(-length // more)


def text_for(provider: Provider, words: str, facts: Facts, balance: Decimal) -> str:
    texts: dict[Provider, Callable[[], str]] = {
        "telegram": lambda: chat_text(words, facts, balance), "line": lambda: chat_text(words, facts, balance),
        "whatsapp": lambda: template_text(facts, balance), "semaphore": lambda: sms_text(words, facts, balance, answers=False),
        "twilio": lambda: sms_text(words, facts, balance, answers="sms" in facts.accounts and can_answer(facts.accounts["sms"].address)),
    }
    return texts[provider]()


Problem = Literal["business", "client_name", "link", "test"]
"""business: no business name yet. client_name: WhatsApp's text starts with it. link: phone networks block links and phone
numbers in an SMS. test: Semaphore never sends a text that starts with "test"."""


def problem(provider: Provider, words: str, facts: Facts) -> Problem | None:
    """What stands in the way of one text, before anyone approves it. The person can still send it themselves."""
    if not facts.business:
        return "business"
    if provider == "whatsapp" and not (facts.client or "").strip():
        return "client_name"
    if provider in ("semaphore", "twilio") and (LINK.search(f"{facts.business}\n{words}\n{facts.label}")
                                                or PHONE.search(DAY.sub("", f"{facts.business}\n{words}"))):
        return "link"
    return "test" if provider == "semaphore" and facts.business.casefold().startswith("test") else None
