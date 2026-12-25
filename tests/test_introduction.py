"""The introduction must be the same film on the website, Android and Apple devices."""

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).parents[1]
WEB = (ROOT / "apps/web/src/features/film/scenes.ts").read_text()
APPLE = (ROOT / "apps/apple/Vayad/Core/IntroScene.swift").read_text()
FILM = ROOT / "apps/apple/Vayad/Resources/Film/introduction.mp4"
SOUNDS = (ROOT / "public/film/voice.m4a", ROOT / "public/film/score.m4a")
SCENES = ["open", "write", "style", "plan", "share"]
LENGTH = float(re.findall(r"export const LENGTH = ([\d.]+);", WEB)[0])

Line = tuple[str, str, float, float]


def playtime(film: bytes) -> float:
    """How long an MPEG-4 file plays, from its movie header."""
    at = film.index(b"mvhd") + 4
    if film[at]:  # Version 1 has 64-bit times.
        scale, length = int.from_bytes(film[at + 20:at + 24]), int.from_bytes(film[at + 24:at + 32])
    else:
        scale, length = int.from_bytes(film[at + 12:at + 16]), int.from_bytes(film[at + 16:at + 20])
    return length / scale


def swift_cases(name: str) -> dict[str, str]:
    body = re.search(rf"var {name}: \w+ \{{\n(.*?)\n    \}}", APPLE, re.DOTALL)
    assert body
    return dict(re.findall(r'case \.(\w+): "?([^"\n]+)"?', body[1]))


def web_scenes() -> dict[str, tuple[str, float, float, bool, list[Line]]]:
    found = re.findall(r"\{id: '(\w+)', start: ([\d.]+), still: ([\d.]+), title: '([^']+)',( premium: true,)? said: \[\n(.*?)\]\},", WEB, re.DOTALL)
    return {name: (title, float(start), float(still), bool(premium), [
        (kind, text, float(at), float(until)) for kind, text, at, until in
        re.findall(r"\{as: '(\w+)', text: '([^']+)', at: ([\d.]+), until: ([\d.]+)\}", said)])
        for name, start, still, title, premium, said in found}


def apple_lines() -> dict[str, list[Line]]:
    body = APPLE[APPLE.index("var said:"):APPLE.index("var text:")]
    return {name: [(kind, text, float(at), float(until)) for kind, text, at, until in
                   re.findall(r'IntroLine\(\.(\w+), "([^"]+)", at: ([\d.]+), until: ([\d.]+)\)', lines)]
            for name, lines in re.findall(r"case \.(\w+): \[\n(.*?)\n        \]", body, re.DOTALL)}


class IntroductionTests(unittest.TestCase):
    def test_every_device_says_the_same_at_the_same_time(self) -> None:
        web, said = web_scenes(), apple_lines()
        self.assertEqual(list(web), SCENES)
        self.assertEqual(list(said), SCENES)
        self.assertIn(f"static let length: TimeInterval = {LENGTH}", APPLE)
        titles, starts, stills = (swift_cases(name) for name in ("title", "start", "still"))
        for name, (title, start, still, _premium, lines) in web.items():
            self.assertGreater(len(lines), 2, name)
            self.assertEqual((title, start, still, lines), (titles[name], float(starts[name]), float(stills[name]), said[name]))
        self.assertEqual([name for name in web if web[name][3]], ["plan"])
        self.assertIn("var premium: Bool { self == .plan }", APPLE)

    def test_nobody_is_rushed_or_cut_off(self) -> None:
        lines = [(text, at, until) for scene in web_scenes().values() for _kind, text, at, until in scene[4]]
        for (text, at, until), after in zip(lines, [*lines[1:], ("", LENGTH, LENGTH)], strict=True):
            self.assertLessEqual(until, after[1], f"{text} is still being said when {after[0]} begins")
            self.assertLess(len(text.split()) / (until - at), 5.2, text)

    def test_the_apple_app_has_the_whole_film(self) -> None:
        film = FILM.read_bytes()
        self.assertEqual(film[4:8], b"ftyp")
        self.assertAlmostEqual(playtime(film), LENGTH, delta=.1)
        # The kind of picture Apple devices play from a file, and its sound.
        for part in (b"hvc1", b"mp4a"):
            self.assertIn(part, film)
        # It starts to play before all of it is read, and it stays small enough for a download over a phone network.
        self.assertLess(film.index(b"moov"), film.index(b"mdat"))
        self.assertLess(len(film), 16_000_000)

    def test_the_website_has_the_voice_and_the_music(self) -> None:
        for sound in SOUNDS:
            data = sound.read_bytes()
            self.assertEqual(data[4:8], b"ftyp", sound.name)
            self.assertIn(b"mp4a", data, sound.name)
            self.assertAlmostEqual(playtime(data), LENGTH, delta=.5, msg=sound.name)
            # Silence needs a few hundred bytes a second. Speech and music need several thousand.
            self.assertGreater(len(data) / playtime(data), 3000, f"{sound.name} is silent")
        self.assertEqual({path.name for path in (ROOT / "public/film").iterdir()}, {sound.name for sound in SOUNDS})

    def test_it_promises_nothing_that_is_switched_off(self) -> None:
        words = " ".join(text for scene in web_scenes().values() for _kind, text, _at, _until in scene[4]).lower()
        # The one sentence about sending says that the test doesn't.
        self.assertEqual(words.count("sent"), 1)
        self.assertIn("then test it. nothing is sent.", words)
        for word in ("send", "email", "pays", "automatic", "collect"):
            self.assertNotIn(word, words)


if __name__ == "__main__":
    unittest.main()
