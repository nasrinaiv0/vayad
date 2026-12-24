"""Decide what a client's emails mean for a follow-up, with fixed rules in English and Filipino.

The text comes from outside, so it can only choose one of the outcomes below. No AI reads it. Anything about the
invoice that is not understood pauses the follow-up, and so does a request for more time that comes with a problem.
"""
import re
from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Literal

Outcome = Literal["send", "more_time", "paid", "question", "stop", "unclear"]
CAUTION: tuple[Outcome, ...] = ("stop", "question", "paid", "unclear", "more_time", "send")  # the first one found wins
MAX_TEXT = 10_000


@dataclass(frozen=True)
class ClientEmail:
    subject: str = field(repr=False)
    references: str = field(repr=False)  # the message IDs it answers
    text: str = field(repr=False)
    automatic: bool  # an out-of-office or other automatic reply


def _any(*patterns: str) -> re.Pattern[str]:
    return re.compile("|".join(patterns), re.IGNORECASE)


DAY = r"(?:mon|tues|wednes|thurs|fri|satur|sun)day|lunes|martes|miyerkules|huwebes|biyernes|sabado|linggo"
MONTH = r"(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.? \d{1,2}|\d{1,2} (?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*"
WHEN = (rf"(?:next|this coming|end of|after|until|till|later|tomorrow|soon|payday|in (?:a|an|one|two|three|\d+) (?:few )?(?:days?|weeks?|months?)|"
        rf"{DAY}|{MONTH}|susunod na|katapusan|bukas|sweldo|sahod)")
PAY = r"(?:pay|settle|transfer|remit|send (?:you |over )?(?:the |my )?(?:payment|money))"
WILL = r"(?:can|could|may|might|will|would|shall|able to|going to|plan to|let me|i'll|we'll|i'd|we'd)"
PAY_LATER = r"(?:magbabayad|babayaran|makakabayad|bayaran|bayad|pwede|puwede)"

MORE_TIME = _any(
    r"\bextensions?\b", r"\bextend\b", r"\b(?:more|extra|additional) (?:time|days?|weeks?)\b", r"\bpalugit\b",
    rf"\b{WILL}\b.{{0,60}}\b{PAY}\b.{{0,60}}\b{WHEN}\b", rf"\b{WHEN}\b.{{0,60}}\b{WILL}\b.{{0,60}}\b{PAY}\b",
    rf"\b{WHEN}\b.{{0,60}}\b{PAY_LATER}\b", rf"\b{PAY_LATER}\b.{{0,60}}\b{WHEN}\b")
PAID = _any(
    r"\bpaid\b", r"\b(?:sent|made|completed|transferred|remitted)\b.{0,20}\b(?:payment|money|amount|full)\b",
    r"\bpayment\b.{0,20}\b(?:sent|made|done|completed|through)\b", r"\btransfer\b.{0,20}\b(?:sent|made|done|completed|through)\b",
    r"\bbayad na\b", r"\b(?:nagbayad|nakabayad|nakapagbayad|nabayaran)\b", r"\bbinayaran ko\b")
NOT_PAID = _any(r"\b(?:not|never|haven't|hasn't|didn't|isn't|wasn't|unpaid|will be|to be|get it|hindi|di pa|wala pa)\b.{0,30}\b(?:paid|payment|transfer|bayad|nagbayad|nakabayad|nabayaran)\b")
PROBLEM = _any(
    r"\b(?:wrong|incorrect|mistake|error|dispute|disputed|disagree|refund|cancel|cancelled|canceled|overcharged?|complaint|lawyer|scam|fraud)\b",
    r"\btoo (?:much|high|expensive)\b", r"\bnot what (?:we|i|you)\b", r"\bnot (?:right|correct)\b",
    r"\b(?:never|didn't|did not|don't|do not)\b.{0,20}\b(?:order|ordered|agree|agreed|receive|received|ask for|asked for|owe|recognize)\b",
    r"\b(?:won't|will not|refuse to|not going to)\b.{0,20}\bpay\b", r"\b(?:mali|sobra|kulang|reklamo)\b", r"\bhindi (?:ko|namin|tama)\b")
STOP = _any(
    r"\bunsubscribe\b", r"\bstop (?:email|e-mail|contact|send|messag|remind|writ|bother|this|these|it)\w*", r"\bremove me\b",
    r"\b(?:don't|do not|never) (?:email|e-mail|contact|message|write)\b", r"\b(?:huwag|wag)\b.{0,30}\b(?:mag-?)?(?:email|message|text|contact)\b", r"\btigilan\b")
ABOUT_PAYMENT = _any(
    r"\b(?:invoice|estimate|quote|quotation|bill|billing|balance|payment|payments|pay|paying|paid|reminder|extension|palugit)\b",
    r"\b(?:bank|wire|the) transfer\b", r"\b(?:nag|mag|naka|naba|ba)?ba(?:yad|bayad|yaran)\w*\b", r"\bbayad\b")

HISTORY = re.compile(r"^(?:-{2,} ?original message|_{10,}$|(?:from|sent|mula kay): |.*\bwrote: ?$)", re.IGNORECASE)
SENTENCE = re.compile(r"[^.!?\n]+(?:[.!?]+|\n|$)")


def _own_words(text: str, sender: str) -> str:
    """What the client wrote, without the message they answered or their signature. Our own reminder says "paid"."""
    kept: list[str] = []
    for raw in text.replace("\u2019", "'").splitlines():
        line = raw.strip()
        if raw.rstrip() == "--" or raw == "-- " or HISTORY.match(line) or (sender and sender.casefold() in line.casefold()):
            break
        if not line.startswith(">") and not line.casefold().startswith("sent from my "):
            kept.append(line)
    return "\n".join(kept).strip()


def _meaning(words: str) -> Outcome:
    if not words or len(words) > MAX_TEXT:
        return "unclear"
    if STOP.search(words):
        return "stop"
    later = bool(MORE_TIME.search(words))
    sentences = SENTENCE.findall(words)
    if PROBLEM.search(words) or any("?" in s and not MORE_TIME.search(s) for s in sentences):
        return "question"
    if any(PAID.search(s) and not NOT_PAID.search(s) for s in sentences):
        return "paid"
    return "more_time" if later else "unclear"


def _one(email: ClientEmail, *, label: str, message_id: str, sender: str) -> Outcome:
    if email.automatic:
        return "send"
    words = _own_words(email.text, sender)
    start = f"{email.subject}\n{words[:MAX_TEXT]}"
    answers = bool(message_id and message_id in email.references) or label.casefold() in email.subject.casefold()
    if not (answers or ABOUT_PAYMENT.search(start) or STOP.search(start)):
        return "send"  # about something else
    return _meaning(words)


def decide(emails: Sequence[ClientEmail], *, label: str, message_id: str, sender: str) -> Outcome:
    """The most cautious meaning of all the client's new emails. "send" means nothing stands in the way."""
    found = {_one(email, label=label, message_id=message_id, sender=sender) for email in emails}
    return next((outcome for outcome in CAUTION if outcome in found), "send")
