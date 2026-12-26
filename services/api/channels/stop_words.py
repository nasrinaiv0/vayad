"""How a client says stop, in the languages people write to a business in, and how they start again.

A service that already ended a chat tells Vayad itself. These words are for everyone who simply writes them.
"""
import unicodedata
from typing import Literal

from ..client_reply import STOP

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
START = frozenset({"start", "unstop"})
"""Only on its own. Vayad names this one word to a client who stopped."""


def _words(text: str) -> list[str]:
    # Vowel signs in Thai, Hindi and Arabic belong to their word.
    kept = "".join(c if unicodedata.category(c)[0] in "LMN" else " " for c in unicodedata.normalize("NFC", text))
    return kept.casefold().split()


STRONG_WORDS, ALONE_WORDS = (frozenset(" ".join(_words(word)) for word in group.split()) for group in (STRONG, ALONE))


def says_stop(text: str) -> bool:
    words = _words(text[:500])
    if not words:
        return False
    if " ".join(words) in ALONE_WORDS or "".join(words) in STRONG_WORDS:
        return True
    if len(words) <= SHORT and (words[0] in STRONG_WORDS or words[-1] in STRONG_WORDS):
        return True
    return STOP.search(text[:500].replace("’", "'")) is not None


def meaning(text: object) -> Literal["stop", "again", "other"]:
    """What a client's message means for their reminders."""
    if not isinstance(text, str):
        return "other"
    return "stop" if says_stop(text) else "again" if "".join(_words(text[:500])) in START else "other"
