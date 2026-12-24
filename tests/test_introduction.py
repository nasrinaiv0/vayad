"""The introduction must say the same on the website, Android and Apple devices."""

import re
import unittest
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

    def test_it_promises_nothing_that_is_switched_off(self) -> None:
        for word in ("send", "email", "pays", "automatic", "collect"):
            self.assertNotIn(word, " ".join((*swift_cases("title").values(), *swift_cases("text").values())).lower())


if __name__ == "__main__":
    unittest.main()
