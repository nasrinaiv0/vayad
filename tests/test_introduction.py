"""The introduction must say the same on the website, Android and Apple devices."""

import re
import unittest
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).parents[1]
WEB = (ROOT / "apps/web/src/features/film/scenes.ts").read_text()
APPLE = (ROOT / "apps/apple/Vayad/Core/IntroScene.swift").read_text()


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

    def test_it_promises_nothing_that_is_switched_off(self) -> None:
        web = " ".join(re.findall(r"(?:title|text|label): '([^']+)'", WEB))
        for word in ("send", "sent", "email", "pays", "automatic", "collect"):
            for words in (web, *swift_cases("title").values(), *swift_cases("text").values()):
                self.assertNotIn(word, words.lower())


if __name__ == "__main__":
    unittest.main()
