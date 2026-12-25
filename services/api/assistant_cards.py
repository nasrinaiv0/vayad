"""What Aries may show: checked text and at most one card from a closed set.

A model's answer is data. Text and card are checked separately, and whatever does not pass is dropped
here, so the app never shows it. No card does anything by itself: each opens something the person confirms.
"""
from __future__ import annotations

import logging
import re
from decimal import Decimal
from typing import Annotated, Literal, Self

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    TypeAdapter,
    ValidationError,
    model_validator,
)

from .designs import Description
from .invoicing import money

log = logging.getLogger("vayad.assistant")

PRINTABLE = r"^[^\x00-\x08\x0b\x0c\x0e-\x1f\x7f]*$"
LINE = r"^[^\x00-\x1f\x7f]*$"
QUANTITY = r"^(0|[1-9][0-9]{0,5})(\.[0-9]{1,3})?$"
PRICE = r"^(0|[1-9][0-9]{0,8})(\.[0-9]{1,4})?$"
MAX_ANSWER = 1500
MAX_TERMS = 1000


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


# ---- Private details -------------------------------------------------------------------------------

# apps/web/src/features/chat/privateDetails.ts applies the same rules, so the person is told before anything is sent.
_DATE = re.compile(r"\b\d{4}-\d{1,2}-\d{1,2}\b|\b\d{1,2}[-.]\d{1,2}[-.]\d{2,4}\b")
_EMAIL = re.compile(r"[^\s@]@[^\s@]+\.[^\s@]")
_SECRET = re.compile(r"\bpass(?:word|code|phrase)\b\s*(?:is\b|:|=)\s*\S|\b(?:pin|otp|cvv|cvc)\b\D{0,12}\d{3,8}\b", re.IGNORECASE)
_NAMED = re.compile(
    r"\b(?:(?:account|acct|card|routing|tax|vat|passport)\s*(?:id|no|num|number|#)|acct|tin|ssn|sss|iban|swift|sort code)\b"
    r"\D{0,16}\d(?:[ -]?\d){4,}", re.IGNORECASE)
_IBAN = re.compile(r"\b[A-Z]{2}\d{2} ?(?:[A-Z0-9]{4} ?){2,7}[A-Z0-9]{1,4}\b")
_LONG = re.compile(r"\d{10}|\b\d{2,4}(?:-\d{2,5}){2,}\b|(?:\+|\b0)\d{1,3}(?:[ ().-]{1,2}\d{2,4}){2,}")
_CARD = re.compile(r"\b\d{4}(?:[ -]?\d{4}){2}[ -]?\d{1,7}\b")


def _is_card(digits: str) -> bool:
    doubled = [int(d) * (2 if i % 2 else 1) for i, d in enumerate(reversed(digits))]
    return sum(d - 9 if d > 9 else d for d in doubled) % 10 == 0


def has_private_details(text: str) -> bool:
    """A password or code, an email address, or a card, bank, tax or phone number. Amounts and dates are fine."""
    plain = _DATE.sub(" ", text)
    return (any(rule.search(plain) for rule in (_EMAIL, _SECRET, _NAMED, _IBAN, _LONG))
            or any(_is_card(re.sub(r"\D", "", match)) for match in _CARD.findall(plain)))


PRIVATE_DETAILS = ("Take out passwords, email addresses, and card, bank, tax or phone numbers. "
                   "Aries doesn’t need them.")

# ---- Cards -----------------------------------------------------------------------------------------


class DraftIdea(Strict):
    kind: Literal["draft"]
    client: Annotated[str, Field(max_length=120, pattern=LINE)]
    description: Annotated[str, Field(min_length=1, max_length=120, pattern=LINE)]
    quantity: Annotated[str, Field(pattern=QUANTITY)]
    unit: Annotated[str, Field(max_length=16, pattern=LINE)]
    unit_price: Annotated[str, Field(pattern=PRICE)]


# General wording only. A promise about the law, a link or a blank to fill in would reach a client as it is.
_NOT_GENERAL = re.compile(
    r"\blegal(?:ly)?\b|\blaws?\b|\blawful(?:ly)?\b|\benforceable\b|\bjurisdictions?\b|\bstatut(?:e|es|ory)\b|\bact no\b"
    r"|\b(?:article|section) \d|\bguarantee[sd]?\b|\bcourts?\b|\battorneys?\b|\blawyers?\b|://|\bwww\.|[\[\]{}<>]", re.IGNORECASE)


def general_wording(text: str) -> str:
    if _NOT_GENERAL.search(text) or has_private_details(text):
        raise ValueError("Terms stay general, without promises about the law, links or blanks")
    return text


class TermsOption(Strict):
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60, pattern=LINE),
                     AfterValidator(general_wording)]
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_TERMS, pattern=PRINTABLE),
                    AfterValidator(general_wording)]


class TermsCard(Strict):
    kind: Literal["terms"]
    options: Annotated[list[TermsOption], Field(min_length=1, max_length=3)]


class DesignCard(Strict):
    """A look the person can send to the design service. Nothing goes there before they press the button."""
    kind: Literal["design"]
    description: Annotated[Description, Field(min_length=3)]


class ReminderStep(Strict):
    when: Literal["before", "on", "after"]
    days: Annotated[int, Field(ge=0, le=90)]

    @model_validator(mode="after")
    def counted_from_the_due_date(self) -> Self:
        if (self.days == 0) != (self.when == "on"):
            raise ValueError("Only a reminder on the due date has no days")
        return self


class RemindersCard(Strict):
    """A suggestion to look at. Automation opens, and nothing is scheduled from here."""
    kind: Literal["reminders"]
    steps: Annotated[list[ReminderStep], Field(min_length=1, max_length=5)]


class PageCard(Strict):
    kind: Literal["page"]
    page: Literal["invoices", "clients", "templates", "automation"]


Card = Annotated[DraftIdea | TermsCard | DesignCard | RemindersCard | PageCard, Field(discriminator="kind")]
_card: TypeAdapter[Card] = TypeAdapter(Card)
_text: TypeAdapter[str] = TypeAdapter(Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_ANSWER, pattern=PRINTABLE)])
_MARKUP = re.compile(r"\*\*|__|`+|^#{1,6}[ \t]+", re.MULTILINE)


def checked_text(value: object) -> str:
    """Plain words. Raises ValueError when there is nothing to show."""
    if not isinstance(value, str):
        raise TypeError("An answer needs text")
    return _text.validate_python(_MARKUP.sub("", value))


def checked_card(value: object, currency: str) -> Card | None:
    """The card, or nothing. A draft must price in the person's own currency."""
    if value is None:
        return None
    try:
        card = _card.validate_python(value)
    except ValidationError:
        log.warning("dropped a card that did not validate")
        return None
    if isinstance(card, DraftIdea):
        price = Decimal(card.unit_price)
        if Decimal(card.quantity) <= 0 or price != money(price, currency):
            log.warning("dropped a draft that cannot be priced")
            return None
    return card


def checked_terms(value: object) -> list[TermsOption]:
    """The options that hold up, without repeats."""
    kept: dict[str, TermsOption] = {}
    for item in value[:3] if isinstance(value, list) else []:
        try:
            option = TermsOption.model_validate(item)
        except ValidationError:
            log.warning("dropped terms that did not validate")
            continue
        kept.setdefault(option.text, option)
    return list(kept.values())


# ---- Words that could read as if something was done ------------------------------------------------

_DONE = r"(?:sent|e-?mailed|issued|paid|charged|refunded|deleted|removed|cancell?ed|scheduled|saved|published)"
_CLAIM = re.compile(
    rf"\b(?:I|we|Aries)(?:['’]ve| have| just| already| now| also)*\s+{_DONE}\b"
    rf"|\b(?:has|have|was|were|is|are) (?:now |just |already |successfully )*(?:been )?(?:successfully )?{_DONE}\b", re.IGNORECASE)


def claims_action(text: str) -> bool:
    """Aries can't send, issue, pay or delete anything. The app says so when its words could suggest it did."""
    return _CLAIM.search(text) is not None
