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
