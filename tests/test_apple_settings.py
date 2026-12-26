"""Settings on iPhone and iPad: the names and the order of the web and Android app."""

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).parents[1]
SWIFT = ROOT / "apps/apple/Vayad"
WEB = ROOT / "apps/web/src/features/settings"
# What only an iPhone or iPad has.
OWN = {"Widgets & Siri", "App lock"}


class AppleSettingsTests(unittest.TestCase):
    def setUp(self):
        self.catalog = (SWIFT / "Core/SettingsCatalog.swift").read_text()
        self.web = (WEB / "settingsCatalog.ts").read_text()

    def names(self, kind: str) -> dict[str, str]:
        block = self.catalog[self.catalog.index(f"    var {kind}: String {{"):]
        block = block[:block.index("\n    }\n")]
        return dict(re.findall(r'case \.(\w+): String\(localized: "([^"]+)"\)', block))

    def test_sections_and_pages_follow_the_web_app(self):
        sections = re.findall(r"\{title: '([^']+)', rows:", self.web)
        self.assertEqual(list(self.names("title").values()), sections)
        titles = dict(re.findall(r'case \.(\w+): String\(localized: "([^"]+)"\)', self.catalog[self.catalog.index("extension SettingsPage"):]
                                 .split("var purpose")[0]))
        order = re.findall(r"\.(\w+)", "".join(re.findall(r"case \.\w+: \[([^\]]*)\]", self.catalog.split("extension SettingsPage")[0])))
        shown = [titles[page] for page in order]
        labels = re.findall(r"label: '([^']+)'", self.web)
        self.assertEqual([name for name in shown if name not in OWN], [name for name in labels if name in shown])
        self.assertEqual(set(shown) - set(labels), OWN)

    def test_settings_have_no_system_symbols_stars_or_gradients(self):
        for name in ("SettingsView", "SettingsParts", "AccountViews", "AppearanceSettings", "InvoiceDefaultsSettings", "RegionSettings",
                     "BusinessSettings", "WordingSettings", "TermsSheet", "SetupView", "SetupParts", "BusinessSetup", "AiConsentQuestion", "ReportSheet", "SettingsFields", "AutomationSettings", "SignInView", "SignInCode", "UnlockView", "WelcomeView", "SecuritySettings", "DataSettings", "SupportSettings", "PlanView"):
            source = (SWIFT / f"Features/{name}.swift").read_text()
            for word in ("systemImage", "systemName", "crown", "sparkle", "Gradient(", ".yellow"):
                self.assertNotIn(word, source, name)

    def test_signing_in_says_that_the_terms_apply(self):
        line = (WEB / "TermsLine.tsx").read_text().split("signin-fine\">")[1].split("</p>")[0]
        sentence = re.sub(r"\s+", " ", line).strip()
        self.assertIn(sentence, (SWIFT / "Features/SignInView.swift").read_text())
        self.assertIn("Vayad is for people 18 and over.", (SWIFT / "Features/SignInView.swift").read_text())

    def test_ready_made_terms_have_the_web_apps_words(self):
        web = (WEB.parent / "terms/terms.ts").read_text()
        swift = (SWIFT / "Core/TermsWording.swift").read_text()
        offered = re.findall(r"title: '([^']+)', about: .*?, text: '([^']+)'", web)
        self.assertEqual(len(offered), 7)
        self.assertEqual(re.findall(r'title: String\(localized: "([^"]+)"\),\s+text: String\(localized: "([^"]+)"\)', swift), offered)

    def test_the_person_reads_what_ai_gets_before_it_gets_it(self):
        web = (WEB.parent / "chat/AriesParts.tsx").read_text()
        swift = (SWIFT / "Features/AiConsentQuestion.swift").read_text()
        for words in re.findall(r"<dt>([^<]+)</dt><dd>([^<]+)</dd>", web):
            for text in words:
                self.assertIn(text, swift)
        self.assertGreaterEqual(len(re.findall(r"<dt>", web)), 3)

    def test_setup_has_the_web_apps_steps_and_words(self):
        web = "".join((WEB.parent / f"onboarding/{name}.tsx").read_text() for name in ("Onboarding", "steps", "DeviceSetup", "DesignStep"))
        swift = "".join((SWIFT / f"{name}.swift").read_text() for name in ("Core/SetupFlow", "Features/BusinessSetup", "Features/SetupView", "Features/BusinessSettings"))
        for title in ("How will you use Vayad?", "Your business", "Your details", "How clients reach you", "How clients pay you", "Your premium design",
                      "You’re all set", "Who’s invoicing?", "Your usual invoice"):
            self.assertIn(title, web)
            self.assertIn(f'"{title}"', swift)
        flow = re.search(r"const FLOW: readonly Step\[\] = \[([^\]]+)\]", web).group(1)
        self.assertIn("steps: [" + ", ".join("." + step for step in re.findall(r"'(\w+)'", flow)) + "]", swift)


if __name__ == "__main__":
    unittest.main()
