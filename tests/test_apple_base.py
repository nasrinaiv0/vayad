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

    def test_the_app_has_one_window(self):
        # One sign-in, one lock and one place for links to open belong to the whole app.
        self.assertIn("UIApplicationSupportsMultipleScenes: false", (APPLE / "project.yml").read_text())


if __name__ == "__main__":
    unittest.main()
