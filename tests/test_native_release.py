"""Static native distribution checks. No SDK, signing or store access."""
import json
import plistlib
import re
import unittest
from pathlib import Path
from xml.etree import ElementTree

APPS = Path(__file__).resolve().parents[1] / "apps"
ID = "com.nasrinai.vayad"


class NativeReleaseTests(unittest.TestCase):
    def test_android_packaging(self):
        root = APPS / "android"
        config = json.loads((root / "capacitor.config.json").read_text())
        self.assertEqual(config["appId"], ID)
        self.assertIs(config["server"]["cleartext"], False)
        self.assertEqual(config["server"]["androidScheme"], "https")
        self.assertEqual(config["server"]["hostname"], "vayad.nasrinai.com")
        self.assertNotIn("url", config["server"])
        app = root / "android/app"
        gradle = (app / "build.gradle").read_text()
        self.assertIn(f"applicationId '{ID}'", gradle)
        self.assertIn("applicationIdSuffix '.debug'", gradle)
        application = ElementTree.parse(app / "src/main/AndroidManifest.xml").find("application")
        self.assertIsNotNone(application)
        for key in ("allowBackup", "usesCleartextTraffic"):
            self.assertEqual(application.get("{http://schemas.android.com/apk/res/android}" + key), "false")

    def test_apple_distribution(self):
        root = APPS / "apple"
        project = (root / "project.yml").read_text()
        ids = re.findall(r"^\s*PRODUCT_BUNDLE_IDENTIFIER:\s*(\S+)\s*$", project, re.M)
        self.assertEqual(ids, [ID, ID + ".tests"])
        self.assertIn('TARGETED_DEVICE_FAMILY: "1,2"', project)
        self.assertRegex(project, r"Release:\s+VAYAD_API_BASE_URL: https://vayad\.nasrinai\.com\s")
        privacy = plistlib.loads((root / "Vayad/PrivacyInfo.xcprivacy").read_bytes())
        self.assertTrue(privacy["NSPrivacyAccessedAPITypes"])
        entitlements = plistlib.loads((root / "SignIn-iOS.entitlements").read_bytes())
        self.assertIn("Default", entitlements["com.apple.developer.applesignin"])

    def test_apple_disclosures_and_support_do_not_depend_on_billing(self):
        root = APPS / "apple/Vayad"
        policy = plistlib.loads((root / "PrivacyInfo.xcprivacy").read_bytes())
        self.assertIs(policy["NSPrivacyTracking"], False)
        self.assertFalse(policy.get("NSPrivacyTrackingDomains"))
        types = policy["NSPrivacyCollectedDataTypes"]
        names = {item["NSPrivacyCollectedDataType"] for item in types}
        self.assertEqual(len(types), len(names))
        self.assertEqual(names, {"NSPrivacyCollectedDataType" + name for name in (
            "UserID", "EmailAddress", "CustomerSupport", "ProductInteraction", "PerformanceData", "OtherDataTypes",
        )})
        for item in types:
            self.assertIs(item["NSPrivacyCollectedDataTypeTracking"], False)
            self.assertIs(item["NSPrivacyCollectedDataTypeLinked"], True)
            self.assertEqual(item["NSPrivacyCollectedDataTypePurposes"],
                             ["NSPrivacyCollectedDataTypePurposeAppFunctionality"])
        sign_in = (root / "Features/SignInView.swift").read_text()
        self.assertIn("requestedScopes = [.email]", sign_in)
        plans = (root / "Features/PlanView.swift").read_text()
        self.assertNotIn("https://", plans)
        self.assertNotIn("Billing period", plans)
        self.assertIn("mailto:support@nasrinai.com", plans)

    def test_help_distinguishes_temporary_apple_drafts_from_persistent_local_mode(self):
        documents = json.loads((APPS.parent / "contracts/policies/documents.json").read_text())
        help_topics = {item["heading"]: item["body"] for item in documents["support"]["sections"]}
        for heading in ["Where is my draft?", "How can I export or remove data?", "How do I schedule a reminder?"]:
            self.assertIn("Apple", help_topics[heading])
        self.assertIn("leaving local mode", help_topics["Where is my draft?"])
        self.assertIn("Privacy & security", help_topics["How can I export or remove data?"])
        for name in ["terms-of-service", "privacy-policy", "retention"]:
            self.assertEqual(documents[name]["status"], "review-draft")
        self.assertIn("Android", help_topics["How do I sign in?"])

    def test_mobile_checks_cannot_publish_or_sign_a_release(self):
        workflow = (APPS.parent / ".github/workflows/mobile-verification.yml").read_text()
        self.assertIn("  pull_request:", workflow)
        for forbidden in ("pull_request_target", "workflow_dispatch", "secrets.", "id-token:", "push:", "self-hosted", "xlarge"):
            self.assertNotIn(forbidden, workflow)
        jobs = re.findall(r"^    runs-on: (\S+)", workflow, re.MULTILINE)
        self.assertEqual(set(jobs), {"ubuntu-24.04", "xcode-27"})
        self.assertEqual(len(jobs), workflow.count("if: github.event.repository.private == false"))
        self.assertEqual(len(jobs), workflow.count("persist-credentials: false"))
        self.assertIn("permissions:\n  contents: read", workflow)
        uses = re.findall(r"uses: ([^\s]+)", workflow)
        self.assertTrue(uses)
        for action in uses:
            self.assertRegex(action, r"^(?:actions|astral-sh)/[\w-]+@[a-f0-9]{40}$")
        self.assertNotIn(".aab", workflow)
        self.assertNotIn(".apk", workflow)
        self.assertNotIn(".ipa", workflow)
        self.assertNotRegex((APPS.parent / "codemagic.yaml").read_text(), r"(?m)^\s*(?:triggering|publishing):")
        self.assertIn("CODE_SIGNING_ALLOWED=NO", (APPS / "apple/scripts/verify-simulators.sh").read_text())
        self.assertIn("apps/android/scripts/verify.sh", workflow)

    def test_mobile_builders_match_the_selected_sdks(self):
        workflow = (APPS.parent / ".github/workflows/mobile-verification.yml").read_text()
        self.assertIn("/Applications/Xcode_27.2.app/Contents/Developer", workflow)
        self.assertIn("iphoneos --show-sdk-version", workflow)
        self.assertIn("xcode: '27.2'", (APPS.parent / "codemagic.yaml").read_text())
        self.assertIn("cmdline-tools/latest/bin", workflow)
        self.assertIn("android-37.2", workflow)
        self.assertIn("build-tools;37.0.0", workflow)
        android = APPS / "android/android"
        self.assertIn("com.android.tools.build:gradle:9.5.3", (android / "build.gradle").read_text())
        wrapper = (android / "gradle/wrapper/gradle-wrapper.properties").read_text()
        self.assertIn("gradle-9.9.4-bin.zip", wrapper)
        self.assertRegex(wrapper, r"distributionSha256Sum=[0-9a-f]{64}")
