"""Check store asset dimensions, transparency, text lengths and wording.

Run `python3 tools/store_check.py` right before an upload. It needs nothing installed. After making the pictures again and
looking at every one, run it with `--looked-at`. Until then it refuses pictures that are older than what they are made from.
"""

import hashlib
import json
import re
import struct
import sys
import zlib
from dataclasses import dataclass
from pathlib import Path

STORE = Path(__file__).resolve().parents[1] / "store"
SIGNATURE = b"\x89PNG\r\n\x1a\n"
SEE_THROUGH = {4, 6}
# What the pictures are made from: the example business, the captions and drawings, and the steps through the app.
SOURCES = ("world.py", "art/*.ts", "android/*.ts", "apple/*.swift", "apple/*.py", "apple/*.sh",
           "app-store/**/*.png", "google-play/**/*.png")
LOOKED_AT = "looked-at.txt"
APPLE_EULA = "https://www.apple.com/legal/internet-services/itunes/dev/stdeula/"
PRIVACY = "https://vayad.nasrinai.com/privacy"
SERVICE_TERMS = "https://vayad.nasrinai.com/terms"
SUPPORT = "https://vayad.nasrinai.com/support"


@dataclass(frozen=True)
class Picture:
    width: int
    height: int
    alpha: bool = False
    limit: int = 8_000_000


PICTURES = {
    "app-store/header.png": Picture(3840, 1646),
    "app-store/search.png": Picture(3840, 2560),
    "google-play/icon.png": Picture(512, 512, alpha=True, limit=1_048_576),
    "google-play/feature.png": Picture(1024, 500),
}
# Folder, size of each picture, and how many there are.
SETS = {
    "app-store/iphone/6.9-inch": (Picture(1320, 2868), 8),
    "app-store/iphone/6.3-inch": (Picture(1206, 2622), 8),
    "app-store/ipad": (Picture(2064, 2752), 8),
    "google-play/phone": (Picture(1440, 2560), 7),
    "google-play/tablet": (Picture(2560, 1440), 7),
}
LENGTHS = {
    "app-store/name": 30,
    "app-store/subtitle": 30,
    "app-store/promotional-text": 170,
    "app-store/keywords": 100,
    "app-store/description": 4000,
    "app-store/whats-new": 4000,
    "google-play/title": 30,
    "google-play/short-description": 80,
    "google-play/full-description": 4000,
    "google-play/whats-new": 500,
}
CLAIMS = re.compile(r"\b(best|top|leading|cheapest|free trial|discounted)\b|#\s?1\b|[₱$€£]\s?\d|\d\s?% off", re.IGNORECASE)
# Vayad makes invoices: docs/superpowers/specs/2026-12-26-real-invoices-design.md.
OLD_WORDS = re.compile(r"\b(drafts?|estimates?|quotes?|quotations?)\b", re.IGNORECASE)
UNAVAILABLE = re.compile(r"\b(premium|aries)\b", re.IGNORECASE)
OTHER_STORE = {
    "app-store": re.compile(r"\b(android|google play|play store)\b", re.IGNORECASE),
    "google-play": re.compile(r"\b(iphone|ipad|ios|app store|siri|apple)\b", re.IGNORECASE),
}


def _pixels_intact(data: bytes, stride: int, height: int) -> bool:
    """Check the non-interlaced 8-bit RGB(A) files our store renderer exports."""
    offset = len(SIGNATURE)
    image = bytearray()
    finished = False
    while offset + 12 <= len(data):
        size, kind = struct.unpack_from(">I4s", data, offset)
        end = offset + 8 + size
        if end + 4 > len(data) or zlib.crc32(data[offset + 4:end]) != struct.unpack_from(">I", data, end)[0]:
            return False
        if kind == b"IHDR":
            if offset != len(SIGNATURE):
                return False
        elif kind == b"IDAT":
            if finished:
                return False
            image.extend(data[offset + 8:end])
        elif kind == b"IEND":
            if size or end + 4 != len(data):
                return False
            break
        else:
            if kind in {b"tRNS", b"acTL"} or (kind[0] < 97 and kind != b"PLTE"):
                return False
            if image:
                finished = True
        offset = end + 4
    else:
        return False

    # Bound inflation by the requested dimensions, never by values from an unchecked file.
    expected = stride * height
    decoder = zlib.decompressobj()
    try:
        rows = decoder.decompress(image, expected + 1)
    except zlib.error:
        return False
    return decoder.eof and not decoder.unused_data and len(rows) == expected and all(f <= 4 for f in rows[::stride])


def picture_problem(file: Path, rule: Picture) -> str | None:
    if file.stat().st_size > rule.limit:
        return f"is larger than {rule.limit:,} bytes"
    data = file.read_bytes()
    if len(data) < 33 or data[:16] != SIGNATURE + b"\0\0\0\rIHDR":
        return "isn't a complete PNG"
    width, height, depth, colour = struct.unpack_from(">IIBB", data, 16)
    if (width, height) != (rule.width, rule.height):
        return f"is {width} × {height}, not {rule.width} × {rule.height}"
    if rule.alpha and colour != 6:
        return "isn't a 32-bit PNG"
    if not rule.alpha and colour in SEE_THROUGH:
        return "can be see-through, which the stores refuse"
    if depth != 8 or colour not in (2, 6) or data[26:29] != bytes(3):
        return "must use the gallery's 8-bit RGB or RGBA non-interlaced PNG format"
    if not _pixels_intact(data, 1 + width * (4 if rule.alpha else 3), height):
        return "has incomplete, corrupt or see-through PNG data"
    return None


def _word_problems(field: str, text: str) -> list[str]:
    found = []
    length, limit = len(text.strip()), LENGTHS[field]
    if not length:
        found.append("is empty")
    if length > limit:
        found.append(f"has {length} letters, and the store takes {limit}")
    if claim := CLAIMS.search(text):
        found.append(f"makes a claim or names a price: {claim[0]!r}")
    if old := OLD_WORDS.search(text):
        found.append(f"calls an invoice something else: {old[0]!r}")
    if other := OTHER_STORE[field.split("/")[0]].search(text):
        found.append(f"names the other store or its devices: {other[0]!r}")
    if field.endswith("keywords"):
        words = text.strip().split(",")
        if len(set(words)) < len(words) or any(word != word.strip() for word in words):
            found.append("wastes room on spaces or repeated words")
    return found


def word_problems(field: str, text: str) -> list[str]:
    found = _word_problems(field, text)
    if unavailable := UNAVAILABLE.search(text):
        found.append(f"advertises a feature unavailable on the free plan: {unavailable[0]!r}")
    return found


def apple_links(text: str) -> list[str]:
    """Plain URLs, with no HTML, tracking suffixes or punctuation that breaks automatic links."""
    tokens = text.split()
    missing = [f"needs the {name} link {url}" for name, url in (
        ("Apple Terms of Use (EULA)", APPLE_EULA), ("Privacy Policy", PRIVACY),
        ("Vayad Terms of Service", SERVICE_TERMS),
    ) if url not in tokens]
    if not re.search(r"\bVayad\b", re.sub(r"\S*://\S+|\S+@\S+", "", text), re.IGNORECASE):
        missing.append("must name Vayad")
    return missing


def apple_descriptions(store: Path = STORE) -> list[str]:
    """Check the primary description and every additional App Store language independently."""
    root = store / "listing/app-store"
    problems: list[str] = []
    for path in sorted({root / "description.txt", *root.rglob("description.txt")}):
        text = path.read_text(encoding="utf-8") if path.is_file() else ""
        label = path.relative_to(store)
        problems.extend(f"{label} {error}" for error in apple_links(text))
        if path.parent != root:
            problems.extend(f"{label} {error}" for error in word_problems("app-store/description", text))
    return problems


def paid_review(root: Path = STORE / "paid-review") -> list[str]:
    """Validate the staged English subscription fields. They are never upload inputs."""
    problems: list[str] = []
    for field, provider in (("app-store/description", "Apple"), ("google-play/full-description", "Google Play")):
        path = root / f"{field}.txt"
        text = path.read_text(encoding="utf-8") if path.is_file() else ""
        issues = _word_problems(field, text)
        if provider == "Apple":
            issues.extend(apple_links(text))
        for word in ("Free", "Vayad Premium", "monthly", "annual", "renews automatically", "cancel", "refund", provider):
            if not re.search(r"\b" + re.escape(word) + r"\b", text):
                issues.append(f"missing disclosure for {word}")
        for link in (PRIVACY, SERVICE_TERMS):
            if link not in text.split():
                issues.append(f"missing {link}")
        problems.extend(f"paid-review/{field} {issue}" for issue in issues)

    def check(field: str, value: object, limit: int, platform: str, minimum: int = 1) -> None:
        if not (isinstance(value, str) and value == value.strip() and minimum <= len(value) <= limit
                and value.isprintable() and not re.search(r"[<>]", value)
                and not any(rule.search(value) for rule in (CLAIMS, OLD_WORDS, OTHER_STORE[platform]))):
            problems.append(f"Check {platform} {field} wording and length ({minimum}–{limit})")

    try:
        data = json.loads((root / "products.json").read_text(encoding="utf-8"))
        apple, google = data["app-store"], data["google-play"]
        if apple["group"] != "Vayad Premium":
            problems.append("Check the Vayad Premium subscription group")
        for term in ("monthly", "annual"):
            check(f"{term} name", apple[term]["name"], 30, "app-store", 2)
            check(f"{term} description", apple[term]["description"], 45, "app-store")
        if apple["monthly"]["name"] == apple["annual"]["name"]:
            problems.append("Give each billing period a distinct display name")
        check("name", google["name"], 55, "google-play")
        benefits = google["benefits"]
        if not isinstance(benefits, list) or not 1 <= len(benefits) <= 4:
            problems.append("Check the Google Play benefit list (1–4 entries)")
        else:
            for benefit in benefits:
                check("benefit", benefit, 40, "google-play")
    except (KeyError, TypeError, ValueError, OSError):
        problems.append("Missing or invalid paid-review/products.json")
    return problems


def problems(store: Path = STORE) -> list[str]:
    found = []
    found.extend(apple_descriptions(store))
    found.extend(paid_review(store / "paid-review"))
    pictures = dict(PICTURES)
    for folder, (rule, count) in SETS.items():
        files = sorted(path.name for path in (store / folder).glob("*.png"))
        if [name.split("-")[0] for name in files] != [str(number) for number in range(1, count + 1)]:
            found.append(f"{folder} should hold {count} numbered pictures, and has {len(files)}")
        pictures.update({f"{folder}/{name}": rule for name in files})
    for name, rule in pictures.items():
        problem = picture_problem(store / name, rule) if (store / name).is_file() else "is missing"
        if problem:
            found.append(f"{name} {problem}")
    for field in LENGTHS:
        file = store / "listing" / f"{field}.txt"
        found += [f"{field} {problem}" for problem in word_problems(field, file.read_text(encoding="utf-8") if file.is_file() else "")]
    return found


def sources(store: Path = STORE) -> str:
    digest = hashlib.sha256()
    for file in sorted(path for pattern in SOURCES for path in store.glob(pattern) if path.is_file()):
        digest.update(f"{file.relative_to(store)}\0".encode() + file.read_bytes() + b"\0")
    return digest.hexdigest()


def old_pictures(store: Path = STORE) -> list[str]:
    """Not one of the problems above, because a pull request may change a caption before the pictures follow."""
    note = store / LOOKED_AT
    if note.is_file() and note.read_text().strip() == sources(store):
        return []
    return ["The pictures or their sources have changed since review. Rebuild and review them, see store/README.md"]


if __name__ == "__main__":
    wrong = problems()
    if "--looked-at" in sys.argv[1:] and not wrong:
        (STORE / LOOKED_AT).write_text(sources() + "\n")
    wrong += old_pictures()
    print("\n".join(wrong) or "Store asset checks passed. Verify paid features and review access separately before submission.")
    sys.exit(bool(wrong))
