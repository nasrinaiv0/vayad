"""How a client says stop, in the languages people write to a business in, and how they start again.

A service that already ended a chat tells Vayad itself. These words are for everyone who simply writes them.
"""
import re
import unicodedata
from typing import Literal

STOP = re.compile(
    r"\bunsubscribe\b|\bstop (?:email|e-mail|contact|send|messag|remind|writ|bother|this|these|it)\w*|\bremove me\b"
    r"|\b(?:don't|do not|never) (?:email|e-mail|contact|message|write)\b"
    r"|\b(?:huwag|wag)\b.{0,30}\b(?:mag-?)?(?:email|message|text|contact)\b|\btigilan\b",
    re.IGNORECASE,
)

STRONG = """
stop stopall unsubscribe revoke optout
tigil itigil hinto ihinto tigilan hunong undang undanga ayaw
parar parem detener arrêt arrêter arrête
stopp aufhören abmelden ferma disdici afmelden
berhenti hentikan henti หยุด ยกเลิก dừng ngừng
停止 停止する 中止 解除 やめて 退订 退訂 停 取消 중지 그만 수신거부
توقف إيقاف قف रोकें बंद रुकें
dur durdur iptal zatrzymaj wypisz sluta avsluta стоп стій отписаться відписатися
"""
"""Clear on their own, and also as the first or last word of a short message."""
ALONE = STRONG + "end cancel quit fin ende alto pare basta cancelar cancela annuler abbrechen annulla ayoko huwag wag kanselahin"
"""Clear only when nothing else is written. "Cancel the order" is about something else."""
SHORT = 4
PHRASES = tuple(re.compile(phrase) for phrase in (
    r"\bno more (?:messages?|texts?|sms|reminders?)\b", r"\bleave me alone\b", r"\b(?:don ?t|do not|never) (?:text|sms|remind)\b",
    r"\bstop (?:text|send|call|messag|remind|writ|contact|spam|now|please)\w*", r"\bwant (?:you|this|these|them|it) to stop\b",
    r"\bpaki ?(?:tigil|hinto|stop)\w*",
    r"\b(?:huwag|wag)(?: (?:n[iy]*yo|ninyo|na|po|mo|(?:ako|kami|kayo)(?:ng)?|muna)){0,6} (?:mag |nag |pag |i|mag|nag|pag)?(?:text|message|chat|email|remind)\w*"))
"""What people write in a sentence. Punctuation is gone by then, so "don't" is two words."""
VISIT = re.compile(r"\bstop (?:by|over|in)\b")
"""Someone who wants to stop by is coming with the money."""
START = frozenset({"start", "unstop"})
"""Only on its own. Vayad names this one word to a client who stopped."""


def _words(text: str) -> list[str]:
    # Vowel signs in Thai, Hindi and Arabic belong to their word.
    kept = "".join(c if unicodedata.category(c)[0] in "LMN" else " " for c in unicodedata.normalize("NFKC", text))
    return kept.casefold().split()


STRONG_WORDS, ALONE_WORDS = (frozenset(" ".join(_words(word)) for word in group.split()) for group in (STRONG, ALONE))
UNSPACED = tuple(word for word in STRONG_WORDS if len(word) > 1 and unicodedata.name(word[0]).startswith(("THAI", "CJK", "HIRAGANA", "HANGUL")))


def says_stop(text: str) -> bool:
    start = text[:500]
    words = _words(start)
    if not words:
        return False
    plain = " ".join(words)
    if plain in ALONE_WORDS or "".join(words) in STRONG_WORDS:
        return True
    # A signature can follow a one-line request. A visit ("stop by") is not a request.
    if "\n" in start and " ".join(_words(start.partition("\n")[0])) in STRONG_WORDS:
        return True
    if len(words) <= SHORT and (words[-1] in STRONG_WORDS or (words[0] in STRONG_WORDS and not VISIT.match(plain))):
        return True
    return any(phrase.search(plain) for phrase in PHRASES) or STOP.search(start.replace("’", "'")) is not None


def may_say_stop(text: str) -> bool:
    """A stop word somewhere in a longer message. It could be about something else, so it only pauses."""
    said = VISIT.sub("", " ".join(_words(text[:500])))
    return not STRONG_WORDS.isdisjoint(said.split()) or any(word in said for word in UNSPACED)


def meaning(text: object) -> Literal["stop", "again", "unsure", "other"]:
    """What a client's message means for their reminders."""
    if not isinstance(text, str):
        return "other"
    if says_stop(text):
        return "stop"
    return "unsure" if may_say_stop(text) else "again" if "".join(_words(text[:500])) in START else "other"
