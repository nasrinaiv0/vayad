"""The introduction must say the same on the website, Android and Apple devices."""

import json
import re
import unittest
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).parents[1]
WEB = (ROOT / "apps/web/src/features/film/scenes.ts").read_text()
APPLE = (ROOT / "apps/apple/Vayad/Core/IntroScene.swift").read_text()


def playtime(sound: bytes) -> float:
    """How long an MPEG-4 file plays, from its movie header."""
    at = sound.index(b"mvhd") + 4
    if sound[at]:  # Version 1 has 64-bit times.
        scale, length = int.from_bytes(sound[at + 20:at + 24]), int.from_bytes(sound[at + 24:at + 32])
    else:
        scale, length = int.from_bytes(sound[at + 12:at + 16]), int.from_bytes(sound[at + 16:at + 20])
    return length / scale


def swift_cases(name: str) -> dict[str, str]:
    body = re.search(rf"var {name}: \w+ \{{\n(.*?)\n    \}}", APPLE, re.DOTALL)
    assert body
    return dict(re.findall(r'case \.(\w+): "?([^"\n]+)"?', body[1]))


class IntroductionTests(unittest.TestCase):
    def test_scenes_have_the_same_words_and_length(self) -> None:
        scenes = re.findall(
            r"\{id: '(\w+)', title: '([^']+)', text: '([^']+)', seconds: ([\d.]+)(, premium: true)?\}", WEB)
        self.assertEqual([scene[0] for scene in scenes], ["open", "write", "style", "plan", "share"])
        native = {name: swift_cases(name) for name in ("title", "text", "seconds")}
        for scene, title, text, seconds, _premium in scenes:
            # The Apple app has no message that becomes a filled-in draft, so its second scene shows the form.
            if scene == "write":
                self.assertNotIn("Aries", native["title"][scene] + native["text"][scene])
                continue
            self.assertEqual((title, text, float(seconds)),
                             (native["title"][scene], native["text"][scene], float(native["seconds"][scene])))
        self.assertEqual([scene[0] for scene in scenes if scene[4]], ["plan"])
        self.assertIn("var premium: Bool { self == .plan }", APPLE)

    def test_the_made_up_invoice_is_the_same(self) -> None:
        block = WEB[WEB.index("export const EXAMPLE"):]
        web = dict(re.findall(r"(\w+): '([^']+)'", block))
        apple = dict(re.findall(r'static let (\w+) = "([^"]+)"', APPLE))
        self.assertEqual({key: web[key] for key in apple}, apple)
        self.assertEqual(set(web) - set(apple), {"message"})

    def test_the_plan_in_the_film_has_the_right_dates(self) -> None:
        stops = {stop: (label, when) for stop, label, when in re.findall(
            r"\{id: '(\w+)', y: \d+, label: '([^']+)', when: '([^']+)'", WEB)}
        self.assertEqual(list(stops), ["before", "due", "paid", "after"])
        due = date(2027, 2, 28)
        for stop, days in (("before", -3), ("due", 0), ("paid", 4), ("after", 7)):
            day = due + timedelta(days=days)
            self.assertEqual(stops[stop][1], f"{day.day} {day:%B}")
        self.assertEqual([stops["before"][0], stops["after"][0]], ["3 days before", "7 days after"])

    def test_the_narrator_reads_every_scene(self) -> None:
        lengths = json.loads((ROOT / "public/film/narration.json").read_text())
        scenes = dict(re.findall(r"\{id: '(\w+)', title: '[^']+', text: '([^']+)', seconds", WEB))
        self.assertEqual(list(lengths), list(scenes))
        for scene, words in scenes.items():
            sound = (ROOT / f"public/film/{scene}.m4a").read_bytes()
            self.assertEqual(sound[4:8], b"ftyp", scene)
            self.assertIn(b"mp4a", sound, scene)
            # AAC adds a little silence at the end, so the two lengths are close but never equal.
            self.assertAlmostEqual(playtime(sound), lengths[scene] / 1000, delta=.15, msg=scene)
            # Nobody reads faster than five words a second or needs more than twelve seconds for one scene.
            self.assertGreater(playtime(sound), len(words.split()) / 5, scene)
            self.assertLess(playtime(sound), 12, scene)

    def test_the_sound_button_never_plays_silence(self) -> None:
        for scene in json.loads((ROOT / "public/film/narration.json").read_text()):
            sound = (ROOT / f"public/film/{scene}.m4a").read_bytes()
            # Speech needs several kilobytes a second. The placeholders hold silence and need a few hundred bytes.
            self.assertGreater(len(sound) / playtime(sound), 3000, f"{scene}.m4a has no voice yet")
            self.assertLess(len(sound), 100_000, scene)

    def test_it_promises_nothing_that_is_switched_off(self) -> None:
        web = " ".join(re.findall(r"(?:title|text|label): '([^']+)'", WEB))
        for word in ("send", "sent", "email", "pays", "automatic", "collect"):
            for words in (web, *swift_cases("title").values(), *swift_cases("text").values()):
                self.assertNotIn(word, words.lower())


if __name__ == "__main__":
    unittest.main()
