"""Release gates for the actual iOS app and extension. Platform programs are replaced locally."""
import plistlib
import shutil
import tempfile
import unittest
from datetime import datetime

from tests.apple_package import APP, BUILD, WIDGET, Package, update


class FlightTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.p = Package(folder.name)

    def blocked(self, *args):
        result = self.p.check(*args)
        self.assertNotEqual(result.returncode, 0, result.stdout)
        self.assertNotIn("Traceback", result.stderr)
        return result.stderr

    def test_device_archive_profiles_and_final_store_package(self):
        for flags in ((), ("--store",), ("--profiles", self.p.profiles)):
            result = self.p.check(*flags, "--build", BUILD)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertIn("VayadWidgets", result.stdout)

    def test_missing_or_unexpected_extension_is_not_a_release(self):
        more = self.p.app / "PlugIns/Another.appex"
        more.mkdir()
        self.blocked("--store")
        more.rmdir()
        shutil.rmtree(self.p.widget)
        self.blocked()
        self.blocked("--store")

    def test_identity_version_platform_and_widget_must_match(self):
        for bundle, key, wrong in ((self.p.app, "CFBundleIdentifier", "another.app"), (self.p.widget, "CFBundleIdentifier", APP),
                                   (self.p.widget, "CFBundleVersion", "9999"), (self.p.widget, "CFBundleShortVersionString", "2.0"),
                                   (self.p.app, "CFBundleSupportedPlatforms", ["iPhoneSimulator"]), (self.p.app, "UIDeviceFamily", [1]),
                                   (self.p.widget, "NSExtension", {})):
            with self.subTest(key=key):
                info = bundle / "Info.plist"
                saved = info.read_bytes()
                update(info, **{key: wrong})
                self.blocked("--store")
                info.write_bytes(saved)
        self.assertIn("build", self.blocked("--store", "--build", "998.2").lower())

    def test_privacy_manifest_must_make_it_into_the_app(self):
        file = self.p.app / "PrivacyInfo.xcprivacy"
        update(file, NSPrivacyTracking=True)
        self.blocked("--store")
        file.unlink()
        self.blocked()

    def test_missing_or_unreadable_profile_and_bad_seal_stop_submission(self):
        (self.p.folder / "bad-seal").touch()
        self.blocked("--store")
        (self.p.folder / "bad-seal").unlink()
        file = self.p.widget / "embedded.mobileprovision"
        for bad in (b"", b"garbage", plistlib.dumps({})):
            file.write_bytes(bad)
            self.blocked("--store")
        file.unlink()
        self.blocked("--store")

    def test_device_enterprise_expired_and_wrong_team_profiles_are_refused(self):
        for file, flags in ((self.p.app / "embedded.mobileprovision", ("--store",)),
                            (self.p.profiles / f"{WIDGET}.mobileprovision", ("--profiles", self.p.profiles))):
            saved = file.read_bytes()
            for key, value in (("ExpirationDate", datetime(2001, 1, 1)), ("Platform", ["tvOS"]), ("TeamIdentifier", ["OTHER12345"]),
                               ("ProvisionsAllDevices", True), ("ProvisionedDevices", ["practice"]), ("ApplicationIdentifierPrefix", ["OTHER12345"])):
                with self.subTest(profile=file.name, key=key):
                    update(file, **{key: value})
                    self.blocked(*flags)
                    file.write_bytes(saved)

    def test_apple_must_grant_every_right_to_the_right_target(self):
        file = self.p.widget / "embedded.mobileprovision"
        original = plistlib.loads(file.read_bytes())["Entitlements"]
        for key, value in (("application-identifier", f"PREFIX1234.{APP}"), ("com.apple.developer.team-identifier", "OTHER12345"),
                           ("get-task-allow", True), ("com.apple.security.application-groups", []), ("beta-reports-active", False)):
            with self.subTest(key=key):
                update(file, Entitlements={**original, key: value})
                self.blocked("--store")

    def test_wrong_team_or_swapped_signature_cannot_pass(self):
        file = self.p.signature(self.p.app)
        update(file, **{"application-identifier": f"PREFIX1234.{WIDGET}"})
        self.blocked("--store")
        update(file, **{"application-identifier": f"PREFIX1234.{APP}", "com.apple.developer.team-identifier": "OTHER12345"})
        self.blocked("--store")

    def test_missing_expected_team_fails_closed(self):
        self.p.env.pop("APPLE_TEAM_ID")
        self.blocked("--store")
        self.blocked("--profiles", self.p.profiles)
