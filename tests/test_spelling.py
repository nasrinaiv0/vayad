"""Vayad writes American English in every app, policy and store text. Other languages are translated from these texts.
tools/words.ts does the same for the web app."""
import io
import json
import re
import tokenize
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BRITISH = re.compile(
    r"(?:col|fav|behavi|neighb|hon|lab|flav|hum)our"
    r"|(?:custom|organ|recogn|summar|synchron|personal|author|final|priorit|apolog)is(?:e|ing|ation)"
    r"|cent(?:re|red)\b|cancell(?:ed|ing)|labell|licence|analyse|\bgrey\b|\btowards\b|catalogue|cheque|programme\b|per cent\b", re.I)


def swift_texts(code: str) -> list[str]:
    """What a person can read: a string with a space or a capital. Codes, names of assets and folders have neither."""
    code = re.sub(r"(?:^|\s)//.*$", "", code, flags=re.M)
    return [text for text in re.findall(r'"((?:\\.|[^"\\\n])*)"', code)
            if "/" not in text and (re.search(r"\s", text.strip()) or re.match("[A-Z]", text))]


def json_texts(value: object) -> list[str]:
    if isinstance(value, dict):
        return [text for part in value.values() for text in json_texts(part)]
    if isinstance(value, list):
        return [text for part in value for text in json_texts(part)]
    return [value] if isinstance(value, str) else []


def python_texts(code: str) -> list[str]:
    """Sentences in the code of the server. Notes for developers and patterns for reading are left out."""
    texts, before = [], tokenize.NEWLINE
    # Tokens, because the server is written for a newer Python than the one that may run this test.
    for token in tokenize.generate_tokens(io.StringIO(code).readline):
        note = token.type == tokenize.STRING and before in (tokenize.NEWLINE, tokenize.INDENT, tokenize.DEDENT, tokenize.NL)
        if token.type in (tokenize.STRING, tokenize.FSTRING_MIDDLE) and not note and re.search(r"\w \w", token.string) \
                and not re.search(r"\\[bsdw]", token.string):
            texts.append(token.string.strip("\"'"))
        if token.type != tokenize.COMMENT:
            before = token.type
    return texts


class SpellingTests(unittest.TestCase):
    def check_texts(self, path: Path, texts: list[str]) -> None:
        self.assertEqual([text for text in texts if BRITISH.search(text)], [], path.relative_to(ROOT))

    def test_the_apple_app(self):
        for path in sorted((ROOT / "apps/apple").rglob("*.swift")):
            # People type both spellings in the search of Settings. Those words are never shown.
            if ".build" not in path.parts and path.name != "SettingsCatalog.swift" and "Tests" not in path.parts[-2]:
                self.check_texts(path, swift_texts(path.read_text()))

    def test_policies_and_shared_texts(self):
        for name in ("policies/documents.json", "messages", "templates", "markets"):
            for path in sorted((ROOT / "contracts" / name).rglob("*.json") if "." not in name else [ROOT / "contracts" / name]):
                self.check_texts(path, json_texts(json.loads(path.read_text())))

    def test_the_server(self):
        for path in sorted((ROOT / "services/api").glob("*.py")):
            self.check_texts(path, python_texts(path.read_text()))

    def test_the_check_finds_them(self):
        self.assertEqual(swift_texts('Text("Pick a colour") // "a colour"\nImage("Colours/ink")\ncase cancelled = "cancelled"'), ["Pick a colour"])
        self.assertEqual(python_texts('"""One colour."""\nraise ValueError("No colour here")\nstate = "cancelled"'), ["No colour here"])
        self.assertTrue(BRITISH.search("Customise your template") and BRITISH.search("It was cancelled"))
        self.assertIsNone(BRITISH.search("Customize the color, then look at the exercise and four hours of analysis"))

    def test_store_texts(self):
        for path in sorted((ROOT / "store/listing").rglob("*.txt")):
            self.check_texts(path, path.read_text().splitlines())


if __name__ == "__main__":
    unittest.main()
