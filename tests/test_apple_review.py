"""Review metadata, separately from signing or uploading an app."""
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from tools import store_check

EULA = "https://www.apple.com/legal/internet-services/itunes/dev/stdeula/"
PRIVACY = "https://vayad.nasrinai.com/privacy"
TERMS = "https://vayad.nasrinai.com/terms"
SUPPORT = "https://vayad.nasrinai.com/support"
COPY = f"Vayad\nTerms of Use (EULA) {EULA}\nPrivacy {PRIVACY}\nService terms {TERMS}\n"


class StoreListing(unittest.TestCase):
    def test_standard_license_and_privacy_in_each_localization(self):
        primary = store_check.STORE / "listing/app-store/description.txt"
        self.assertIn(EULA, primary.read_text())
        with TemporaryDirectory() as folder:
            root = Path(folder)
            locale = root / "listing/app-store/fr-FR"
            locale.mkdir(parents=True)
            (locale.parent / "description.txt").write_text(COPY)
            text = locale / "description.txt"
            text.write_text(COPY.replace(EULA, TERMS))
            self.assertTrue(any("fr-FR" in line and "EULA" in line for line in store_check.apple_descriptions(root)))
            text.write_text(COPY.replace(PRIVACY, SUPPORT))
            self.assertTrue(any("Privacy" in line for line in store_check.apple_descriptions(root)))
            text.write_text(COPY.replace("Privacy", "Confidentialité"))
            self.assertEqual(store_check.apple_descriptions(root), [])

    def test_plain_links_reject_lookalikes_wrong_product_and_punctuation(self):
        for url in ["", TERMS, EULA + ".fake", EULA + "#link", EULA + ",", "https://invalid.test/?" + EULA,
                    EULA.replace("https", "http"), EULA.replace("apple.com", "apple.com.fake")]:
            self.assertTrue(store_check.apple_links(COPY.replace(EULA, url)), url)
        self.assertTrue(store_check.apple_links(COPY.replace("Vayad", "MOVO")))
        self.assertEqual(store_check.apple_links(COPY), [])

    def test_purchase_links_are_visible_even_without_store_products(self):
        root = store_check.STORE.parent / "apps/apple/Vayad/Features"
        plans = (root / "PlanView.swift").read_text()
        disclosure = (root / "SubscriptionLinks.swift").read_text()
        self.assertIn("SubscriptionLinks()", plans)
        for url in (EULA, PRIVACY, TERMS):
            self.assertIn(f'"{url}"', disclosure)
        self.assertIn("Terms of Use (EULA)", disclosure)
        self.assertIn("Privacy Policy", disclosure)


class AppStoreConnect(unittest.TestCase):
    def setUp(self):
        from tools import apple_review
        self.audit = apple_review
        self.records = {
            "apps": [("11", {"bundleId": "com.nasrinai.vayad.beta"}), ("12", {"bundleId": "com.nasrinai.vayad"})],
            "apps/12/appStoreVersions": [
                ("1", {"platform": "IOS", "versionString": "1.0.1"}),
                ("2", {"platform": "IOS", "versionString": "1.0"}),
            ],
            "apps/12/appInfos": [("3", {})],
            "appStoreVersions/2/appStoreVersionLocalizations": [
                ("4", {"locale": "en-US", "description": COPY, "supportUrl": SUPPORT}),
                ("5", {"locale": "fr-FR", "description": COPY, "supportUrl": SUPPORT}),
            ],
            "appInfos/3/appInfoLocalizations": [
                ("6", {"locale": "en-US", "privacyPolicyUrl": PRIVACY}),
                ("7", {"locale": "fr-FR", "privacyPolicyUrl": PRIVACY}),
            ],
        }

    def read(self, path, token):
        self.assertEqual(token, "fake")
        return {"data": [{"id": key, "attributes": attrs} for key, attrs in self.records[path.split("?")[0]]]}

    def audit_listings(self):
        with patch.object(self.audit, "read", self.read):
            return self.audit.metadata("1.0", "fake")

    def test_each_remote_language_is_checked_and_a_partial_pass_fails(self):
        self.assertEqual(self.audit_listings(), (["en-US", "fr-FR"], []))
        self.records["appStoreVersions/2/appStoreVersionLocalizations"][1][1].update(
            description=COPY.replace(EULA, ""), supportUrl=TERMS)
        self.records["appInfos/3/appInfoLocalizations"][1][1]["privacyPolicyUrl"] = None
        _, errors = self.audit_listings()
        self.assertEqual(len(errors), 3)
        self.assertTrue(all("fr-FR" in problem for problem in errors))
        self.assertNotIn("fake", str(errors))

    def test_missing_versions_languages_or_incomplete_results_cannot_pass(self):
        for path in self.records:
            records = self.records[path]
            with self.subTest(path=path), self.assertRaises(self.audit.ReviewError):
                self.records[path] = []
                self.audit_listings()
            self.records[path] = records
        partial = {"data": [{}], "links": {"next": "https://invalid.example/"}}
        with patch.object(self.audit, "read", return_value=partial), self.assertRaisesRegex(self.audit.ReviewError, "incomplete"):
            self.audit.metadata("1.0", "fake")

    def test_ambiguous_information_requires_a_matching_identifier(self):
        self.records["apps/12/appInfos"].append(("88", {}))
        with self.assertRaisesRegex(self.audit.ReviewError, "info-id"):
            self.audit_listings()
        with patch.object(self.audit, "read", self.read):
            self.assertEqual(self.audit.metadata("1.0", "fake", "3"), (["en-US", "fr-FR"], []))
            with self.assertRaises(self.audit.ReviewError):
                self.audit.metadata("1.0", "fake", "999")

    def test_nonmatching_public_documents_and_redirects_fail_without_a_token(self):
        with patch.object(self.audit, "fetch", return_value=b"<html><title>Sign in</title></html>") as fetch:
            problems = self.audit.public_pages()
            self.assertEqual(len(problems), 5)
            self.assertTrue(all(len(call.args) == 1 for call in fetch.call_args_list))
        with self.assertRaises(self.audit.ReviewError):
            self.audit.fetch("https://invalid.example/redirect", "fake")


class StoreKitIntegration(unittest.TestCase):
    def test_apple_installation_and_transaction_must_match_the_selected_track(self):
        root = store_check.STORE.parent / "apps/apple/Vayad"
        store = (root / "Core/AppleStore.swift").read_text()
        self.assertIn("AppTransaction.shared", store)
        self.assertGreaterEqual(store.count(".environment == .sandbox"), 2)
        self.assertGreaterEqual(store.count(".environment == .production"), 2)
        self.assertIn("subscriptionGroupID", store)
        self.assertIn("subscriptionPeriod", store)
        self.assertIn("appAccountToken(", store)
        self.assertIn("Transaction.updates", store)
        self.assertIn("Transaction.unfinished", store)
        self.assertIn("Transaction.currentEntitlements", store)
        self.assertIn("AppStore.sync()", store)
        self.assertIn("transaction.finish()", store)
        self.assertNotIn("UserDefaults", store)
        self.assertNotIn("print(", store)
        plans = (root / "Features/PlanView.swift").read_text()
        self.assertIn("AppleStorePlans(", plans)
        panel = (root / "Features/AppleStorePlans.swift").read_text()
        for text in ["Vayad Premium", "Restore Purchases", "per month", "per year", "renew", "TestFlight"]:
            self.assertIn(text, panel)

    def test_consent_settings_cover_the_payment_terms_writer(self):
        view = (store_check.STORE.parent / "apps/apple/Vayad/Features/AutomationSettings.swift").read_text()
        for word in ["OpenRouter", "business", "your country", "your choices", "recent messages"]:
            self.assertIn(word, view)
