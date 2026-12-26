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


if __name__ == "__main__":
    unittest.main()
