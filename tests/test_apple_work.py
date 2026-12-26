"""What the iPhone app copies from the shared contracts for clients, reminders and messages."""
import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CORE = ROOT / "apps/apple/Vayad/Core"


class AppleWorkTests(unittest.TestCase):
    def test_the_calling_codes_are_the_shared_ones(self):
        regions = json.loads((ROOT / "contracts/markets/regions.json").read_text())
        copied = dict(re.findall(r"\b([A-Z]{2})(\d{1,3})\b", (CORE / "PhoneNumber.swift").read_text()))
        self.assertEqual(copied, {code: region["calling"] for code, region in regions.items() if region["calling"]})

    def test_the_message_cases_are_the_shared_ones(self):
        shared = json.loads((ROOT / "contracts/messages/cases.json").read_text())
        copied = json.loads((ROOT / "apps/apple/VayadTests/Fixtures/message-cases.json").read_text())
        self.assertEqual(copied["reminders"], shared["reminders"])
        self.assertEqual(copied["message"], shared["message"])
        self.assertEqual(copied["ways"], [way for way in shared["ways"] if way["device"] != "android"])

    def test_a_plan_says_what_is_wrong_in_the_web_apps_words(self):
        web = (ROOT / "apps/web/src/features/send/planDays.ts").read_text()
        words = re.findall(r"return '([A-Z][^']+\.)'", web[web.index("export function planProblem"):])
        self.assertEqual(len(words), 6)
        swift = (CORE / "ReminderDraft.swift").read_text()
        self.assertEqual([line for line in words if f'"{line}"' not in swift], [])

    def test_only_the_question_signs_out(self):
        """Signing out clears this device, so every button for it goes through the question that names what gets lost."""
        direct = {}
        for path in sorted((CORE.parent / "Features").glob("*.swift")):
            lines = [line.strip() for line in path.read_text().splitlines() if "account.signOut()" in line]
            if lines:
                direct[path.stem] = lines
        self.assertEqual(sorted(direct), ["AccountViews", "WelcomeView"])
        # After a deletion session, which holds nothing, and behind the question about leaving.
        self.assertEqual(len(direct["WelcomeView"]), 2)
        welcome = (CORE.parent / "Features/WelcomeView.swift").read_text()
        self.assertIn(".logOutQuestion(isPresented: $isLeaving, leave: leave)", welcome)
        self.assertEqual(len(direct["AccountViews"]), 2)
        accounts = (CORE.parent / "Features/AccountViews.swift").read_text()
        self.assertIn("if !account.deviceOnly.isEmpty { isAsking = true }", accounts)

    def test_new_invoice_never_opens_the_old_one(self):
        root = (CORE.parent / "RootView.swift").read_text()
        starts = re.findall(r"onNewInvoice: \{ ([^}]+) \}", root) + re.findall(r"case \.newInvoice: (.+)", root)
        self.assertEqual(len(starts), 5)
        for step in starts:
            self.assertIn("begin(.blank)", step)


if __name__ == "__main__":
    unittest.main()
