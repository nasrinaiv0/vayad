"""What the iPhone and iPad app takes from the web app: icons, colours, licences and shared contracts."""
import re
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
APPLE = ROOT / "apps/apple"


class AppleBaseTests(unittest.TestCase):
    def test_icons_and_colours_are_the_web_apps_own(self):
        check = subprocess.run(["node", "tools/export-ios-icons.mjs", "--check"], cwd=ROOT, capture_output=True, text=True, timeout=120, check=False)
        self.assertEqual(check.returncode, 0, check.stderr)

    def test_pages_have_no_colour_of_the_system(self):
        # Green stays for the switches, which are Apple's own.
        for path in sorted((APPLE / "Vayad").rglob("*.swift")):
            found = re.findall(r"(?:Color|color: ?|fill\(|foregroundStyle\(|tint\()\.(?:orange|yellow|red|blue|mint|teal|cyan|indigo|purple|pink|brown)\b", path.read_text())
            self.assertEqual(found, [], path.name)

    def test_no_icon_the_design_rules_out(self):
        names = re.findall(r"/// (\w+)", (APPLE / "Shared/IconNames.swift").read_text())
        self.assertGreater(len(names), 100)
        self.assertFalse({"Sparkles", "Star", "Crown", "Wand", "WandSparkles", "Gem", "Zap", "BadgeCheck"} & set(names))

    def test_the_app_ships_the_shared_files_and_licences(self):
        project = (APPLE / "project.yml").read_text()
        app = project[project.index("  Vayad:\n"):project.index("  VayadWidgets:\n    type")]
        for path in ("../../contracts/policies/documents.json", "../../contracts/markets/catalog.json",
                     "../../contracts/templates/premium-collection.json", "Licences"):
            self.assertIn(f"- path: {path}\n        buildPhase: resources", app)
        self.assertIn("Cole Bemis", (APPLE / "Licences/LICENSE-LUCIDE.txt").read_text())
        self.assertIn("SIL OPEN FONT LICENSE Version 1.1", (APPLE / "Licences/LICENSE-NUNITO.txt").read_text())

    def test_every_weight_of_the_font_is_listed(self):
        weights = re.search(r"enum LookWeight.*?\n    case (.*?)\n", (APPLE / "Vayad/Shared/Look.swift").read_text(), re.DOTALL).group(1)
        files = [f"Nunito-{weight}.ttf" for weight in re.findall(r'"(\w+)"', weights)]
        self.assertIn(f"UIAppFonts: [{', '.join(files)}]", (APPLE / "project.yml").read_text())
        self.assertEqual(sorted(files), sorted(path.name for path in (APPLE / "Vayad/Resources/Fonts").iterdir()))

    def test_every_sentence_can_be_translated(self):
        """A sentence that reaches the screen as a plain String would stay English in every language."""
        kept = {
            "AppleInvoiceReader.swift": "Tells Apple Intelligence what to look for.",
            "IntroScene.swift": "The lines of the film, timed for English.",
            "InvoiceWords.swift": "Printed on the invoice, in the language of the invoice.",
            "InvoiceNumber.swift": "What the service answers. It is only compared.",
        }
        inside = r'(?:[^"\\]|\\\((?:[^()"]|\([^()]*\))*\)|\\[^(])*'
        # The words after a status are the service's own. They are only compared.
        sentence = re.compile(rf'(?<!localized: )(?<!\.server\(\d\d\d, )"([A-Z]{inside} {inside}[.?!…])"')
        plain = re.compile(r"^( *)(?:[a-z@].*)?(?:var \w+: String\??|func .*-> String\??) \{(?:.*\}$|\n(?:.*\n)*?\1\})", re.MULTILINE)
        found = []
        for source in sorted(path for part in ("Vayad", "Shared", "VayadWidgets") for path in (APPLE / part).rglob("*.swift") if path.name not in kept):
            code = re.sub(r"(?m)^\s*//.*$", "", source.read_text())
            # A view looks up its words in the person's language. A plain String is shown as it is.
            parts = [code] if source.parent.name == "Core" else [part[0] for part in plain.finditer(code)]
            found += [f"{source.name}: {words}" for part in parts for words in sentence.findall(part)]
        self.assertFalse(found, "Write String(localized: …) for\n" + "\n".join(found))

    def test_the_app_names_no_other_platform(self):
        """Apple's guideline 2.3.10. The website keeps the full documents."""
        others = r"Android|Google Play|Play Store|Windows|Samsung|Huawei"
        for source in (path for part in ("Vayad", "Shared", "VayadWidgets") for path in (APPLE / part).rglob("*.swift")):
            code = re.sub(r"(?m)//.*$", "", source.read_text())
            if source.name != "PlatformWords.swift":
                self.assertNotRegex(code, others, source.name)
        documents = (ROOT / "contracts/policies/documents.json").read_text()
        rules = re.findall(r'\("([^"]+)", "([^"]*)"\)', (APPLE / "Vayad/Core/PlatformWords.swift").read_text())
        self.assertGreater(len(rules), 5)
        for theirs, ours in rules:
            self.assertIn(theirs, documents, "A rule without its text")
            documents = documents.replace(theirs, ours)
        self.assertNotRegex(documents, others)

    def test_the_app_has_one_window(self):
        # One sign-in, one lock and one place for links to open belong to the whole app.
        self.assertIn("UIApplicationSupportsMultipleScenes: false", (APPLE / "project.yml").read_text())


if __name__ == "__main__":
    unittest.main()
