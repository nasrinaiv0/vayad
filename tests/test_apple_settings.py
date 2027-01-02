"""Settings on iPhone and iPad: the names and the order of the web and Android app."""

import re
import runpy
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

    def test_every_line_about_a_page_is_the_one_of_the_web(self):
        ours, web = self.names("purpose"), dict(re.findall(r"label: '([^']+)', sub: '([^']+)'", self.web))
        titles = {**self.names("title"), **dict(re.findall(r'case \.(\w+): String\(localized: "([^"]+)"\)', self.catalog[self.catalog.index("extension SettingsPage"):].split("var purpose")[0]))}
        # Text size and the look of a date follow the device here.
        for page, title in titles.items():
            if page in ours and title in web and page not in ("appearance", "region"):
                self.assertEqual(ours[page], web[title])

    def test_pages_have_the_parts_and_the_order_of_the_web(self):
        defaults = (SWIFT / "Features/InvoiceDefaultsSettings.swift").read_text()
        web = (WEB / "InvoiceDefaults.tsx").read_text()
        for text in ("Template", "Browse templates", "Standard"):
            self.assertIn(text, web)
            self.assertIn(f'"{text}"', defaults)
        self.assertLess(defaults.index('SettingsGroup("Template")'), defaults.index("UsualTitle(draft: draft)"))
        rows = r'title="((?:Recurring|Auto)[^"]+)"'
        self.assertEqual(re.findall(r'VayadRow\("((?:Recurring|Auto)[^"]+)"', (SWIFT / "Features/AutomationSettings.swift").read_text()),
                         re.findall(rows, (WEB / "AutomationPanel.tsx").read_text()))
        self.assertIn("Reset appearance", (WEB / "AppearancePanel.tsx").read_text())
        self.assertIn('"Reset appearance"', (SWIFT / "Features/AppearanceSettings.swift").read_text())
        self.assertIn("Suggested for this country", (WEB / "CountrySuggestion.tsx").read_text())
        self.assertIn('"Suggested for this country"', (SWIFT / "Features/RegionSettings.swift").read_text())
        self.assertIn("contracts/markets/regions.json", (ROOT / "apps/apple/project.yml").read_text())

    def test_clearing_this_device_names_everything_that_goes(self):
        data = (SWIFT / "Features/DataSettings.swift").read_text()
        web = (WEB / "ClearData.tsx").read_text()
        question = re.search(r'title="Clear local data\?".*?description="([^"]+)"', web, re.DOTALL)[1]
        self.assertIn(question, data)
        self.assertIn("Removes the open invoice, contacts, chats and business details from this device", web)
        self.assertIn("Removes the open invoice, contacts, chats and business details from this device.", data)

    def test_a_large_copy_has_every_part(self):
        web = (WEB.parents[1] / "lib/personalRecords.ts").read_text()
        parts = re.findall(r"(\w+): 0", web[web.index("Object.keys({"):web.index("satisfies Record")])
        swift = (SWIFT / "Core/RecordParts.swift").read_text()
        self.assertEqual(re.findall(r'"(\w+)"', swift[swift.index("static let sections = ["):].split("]")[0]), parts)

    def test_settings_have_no_system_symbols_stars_or_gradients(self):
        for name in ("SettingsView", "SettingsParts", "AccountViews", "AppearanceSettings", "InvoiceDefaultsSettings", "RegionSettings",
                     "BusinessSettings", "WordingSettings", "TermsSheet", "SetupView", "SetupParts", "BusinessSetup", "AiConsentQuestion", "ReportSheet", "SettingsFields", "AutomationSettings", "SignInView", "SignInCode", "PrivacyCenter", "PrivacyRequestViews", "AppleDisconnectRow", "ReaderSheet", "LockPage", "WidgetSettingsView", "PolicyDraftView", "ReadingViews", "HelpCenter", "SupportSettings", "UnlockView", "WelcomeView", "SecuritySettings", "DataSettings", "SupportSettings", "PlanView"):
            source = (SWIFT / f"Features/{name}.swift").read_text()
            for word in ("systemImage", "systemName", "crown", "sparkle", "Gradient(", ".yellow"):
                self.assertNotIn(word, source, name)

    def test_store_requests_go_to_apple_from_plans_and_deletion(self):
        plans = (SWIFT / "Features/PlanView.swift").read_text()
        deletion = (SWIFT / "Features/PrivacyCenter.swift").read_text()
        self.assertIn("AppleBillingLinks()", plans)
        links = plans.split("struct AppleBillingLinks: View {")[1].split("\n}")[0]
        self.assertEqual(re.findall(r'Link\("([^"]+)", destination: URL\(string: "([^"]+)"\)!\)', links), [
            ("Manage or cancel with Apple", "https://apps.apple.com/account/subscriptions"),
            ("Request a refund from Apple", "https://reportaproblem.apple.com/"),
        ])
        self.assertNotIn("account.", links)
        for block in ("private var beforeYouAsk", "private var storeReminder"):
            self.assertIn("AppleBillingLinks()", deletion.split(block)[1].split("\n    }")[0])
        self.assertIn("Deleting your account doesn’t stop a store subscription.", deletion)
        for block in ("private func scheduled", "case .processing:"):
            self.assertIn("storeReminder", deletion.split(block)[1].split("\n    }")[0])

    def test_the_lock_keeps_what_was_open(self):
        lock = (SWIFT / "Core/DeviceAppLock.swift").read_text()
        # Coming back from another app, the question "Did you send it?" and a form that is half done are still there.
        self.assertIn("if lock.locked && !isCovered {", lock)
        self.assertIn("window.show(isCovered ? lock : nil)", lock)
        # Below the lock nothing renews, asks for Face ID or opens the place a widget asked for.
        self.assertIn(".environment(\\.scenePhase, lock.locked && scenePhase == .active ? .inactive : scenePhase)", lock)
        self.assertIn("appLock.locked ? nil : router.pending", (SWIFT / "RootView.swift").read_text())
        window = (SWIFT / "Features/LockWindow.swift").read_text()
        self.assertIn("windowLevel = .alert + 1", window)
        self.assertIn("accessibilityElementsHidden = true", window)

    def test_apple_takes_the_passcode_and_only_a_current_check_opens_vayad(self):
        lock = (SWIFT / "Core/DeviceAppLock.swift").read_text()
        controls = (SWIFT / "Features/LockPage.swift").read_text()
        returning = (SWIFT / "Features/UnlockView.swift").read_text()
        self.assertIn("Use device passcode", controls)
        self.assertIn("Use Face ID", controls)
        self.assertIn("Use Touch ID", controls)
        self.assertIn("DeviceUnlockButtons(", returning)
        self.assertNotRegex(controls + returning, r"SecureField|TextField|keyboardType|\.numberPad")
        self.assertIn(".devicePasscode", lock)
        self.assertIn("evaluateAccessControl(", lock)
        self.assertIn("operation: .useItem", lock)
        self.assertIn("evaluatePolicy(.deviceOwnerAuthentication,", lock)
        self.assertIn("guard context === attempt", lock)
        self.assertIn("context?.invalidate()", lock)
        self.assertIn("guard let passed", returning)

    def test_setup_asks_for_the_name_once(self):
        setup = (SWIFT / "Features/BusinessSetup.swift").read_text()
        self.assertIn("PayGroup(form: form, isInSetup: true)", setup)
        page = (SWIFT / "Features/PaymentMethodsScreen.swift").read_text()
        own = page[page.index("struct SetupPaymentMethods"):page.index("private struct OwnMethods")]
        self.assertIn("form.profile.paymentMethods = $0", own)
        self.assertNotIn("changeBusiness", own)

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
        facts = re.findall(r"\['((?:What|Who) [^']+)', '([^']+)'\]", web)
        self.assertEqual(len(facts), 5)
        for words in facts:
            for text in words:
                self.assertIn(text, swift)
        footers = re.findall(r"footer: '([^']+)'", web)
        self.assertEqual(len(footers), 2)
        for text in footers:
            self.assertIn(text, swift)

    def test_help_has_the_web_apps_topics_and_words(self):
        library = (SWIFT / "Core/HelpAnswers.swift").read_text()
        topics = re.search(r"TOPICS = \[(.*?)\]", (WEB.parent / "help/helpTopics.ts").read_text())[1].replace("'", '"')
        self.assertIn(f"static let topics = [{topics}]", library)
        help_center, ours = (WEB.parent / "help/HelpCenter.tsx").read_text(), (SWIFT / "Features/HelpCenter.swift").read_text()
        for words in ("Everyone can report a problem or ask about account access, billing or privacy. Leave out passwords, codes and bank details.",
                      "Try one word, like “PDF” or “reminder”. Or write to us below.", "Contact us", "Report a problem", "Search help"):
            self.assertIn(words, help_center)
            self.assertIn(words, ours)

    def test_requests_have_the_web_apps_words(self):
        """Names, purposes and what each request does come from the same sentences."""
        core = (SWIFT / "Core/PrivacyRequests.swift").read_text() + (SWIFT / "Core/PrivacyRecord.swift").read_text()
        ask = (WEB / "AskUs.tsx").read_text()
        words = [text for pair in re.findall(r"sub: '([^']+)',\s*text: '([^']+)'", ask) for text in pair]
        data = (WEB / "privacyRequestData.ts").read_text()
        for block in ("REQUEST_NAMES", "REQUEST_STATES"):
            words += re.findall(r": '([^']+)'", re.search(rf"{block}[^=]*= \{{(.*?)\}}", data, re.DOTALL)[1])
        self.assertGreater(len(words), 12)
        for text in words:
            self.assertIn(f'"{text}"', core)

    def test_the_person_reads_what_deletion_means(self):
        page = " ".join((WEB / "AccountDeletion.tsx").read_text().split())
        ours = (SWIFT / "Features/PrivacyCenter.swift").read_text()
        for name in ("What we delete", "What stays, and why", "Before you ask"):
            text = re.search(rf"<h\d[^>]*>{name}</h\d>\s*<p>(.*?)</p>", page)[1]
            # The app names no other platform's store.
            words = re.sub(r"<[^>]+>|\{' '\}", "", text).strip().replace(
                "If you pay through the App Store or Google Play, cancel there.", "If you pay through an app store, cancel in the store where you paid.")
            self.assertIn(words, ours)

    def test_deletion_has_one_recovery_path_and_no_export_while_suspended(self):
        page = (SWIFT / "Features/PrivacyCenter.swift").read_text()
        requests = (SWIFT / "Features/PrivacyRequestViews.swift").read_text()
        for words in ("Reactivate account", "Sign in again", "Delete account", "Keep my account", "30 days"):
            self.assertIn(words, page)
        self.assertIn("AppleDisconnectRow(", page)
        self.assertNotIn("send(.deletion", page)
        self.assertIn("SettingsDestination(page: .deleteAccount)", requests)
        self.assertIn("if kind != .deletion", requests)
        self.assertNotIn("account.deletionGrant ?? account.grant", requests)
        self.assertIn("PersonalCopyButton(grant:", page)
        self.assertNotIn("Everything else works until", page)

    def test_add_account_screens_are_exported_from_the_isolated_simulator_only(self):
        pictures = (SWIFT.parent / "VayadTests/SettingsScreensTests.swift").read_text()
        exported = runpy.run_path(str(SWIFT.parent / "scripts/reader_screens.py"))["SCREENS"]
        expected = {"account-free", "add-account", "add-account-dark", "add-account-large"}
        self.assertEqual(set(exported.get("SettingsScreensTests/testAddingAnAccount", ())),
                         {"settings-" + name for name in expected})
        body = pictures.split("func testAddingAnAccount()", 1)[1].split("\n    }", 1)[0]
        self.assertEqual(set(re.findall(r'picture\("([^"]+)"', body)), expected)
        self.assertIn("AddAccountSheet(", body)
        self.assertIn("account(paid: false)", body)

    def test_recovery_screens_match_the_simulator_export_list(self):
        pictures = (SWIFT.parent / "VayadTests/SettingsScreensTests.swift").read_text()
        exported = runpy.run_path(str(SWIFT.parent / "scripts/reader_screens.py"))["SCREENS"]
        cases = {
            "testScheduledDeletion": {"recovery", "recovery-dark", "recovery-large", "recovery-small"},
            "testOtherRecoveryStates": {"recovery-verify", "recovery-processing", "recovery-offline"},
            "testAfterSchedulingDeletion": {"recovery-scheduled"},
        }
        for test, expected in cases.items():
            self.assertIn(f"func {test}()", pictures)
            body = pictures.split(f"func {test}()", 1)[1].split("\n    }", 1)[0]
            self.assertEqual(set(re.findall(r'picture\("([^"]+)"', body)), expected)
            self.assertEqual(set(exported[f"SettingsScreensTests/{test}"]), {"settings-" + name for name in expected})
        self.assertIn('"/rest/v1/rpc/account_deletion_status"', pictures)
        self.assertIn('"/rest/v1/rpc/schedule_account_deletion"', pictures)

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
