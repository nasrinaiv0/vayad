"""TestFlight receipt checks use only disposable keys and synthetic App Store responses."""
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from tests.apple_package import BUILD, ROOT
from tests.test_app_release import APPLE
from tools import app_release, testflight

VERSION = "0.1.0"
APP_ID = "12345"


def receipt(state="VALID", app=APP_ID, number=BUILD, version=VERSION, platform="IOS", expired=False):
    return {
        "data": [{
            "type": "builds", "id": "app-build",
            "attributes": {"version": number, "processingState": state, "expired": expired},
            "relationships": {
                "app": {"data": {"type": "apps", "id": app}},
                "preReleaseVersion": {"data": {"type": "preReleaseVersions", "id": "train"}},
            },
        }],
        "included": [
            {"type": "apps", "id": app, "attributes": {"bundleId": app_release.BUNDLE}},
            {"type": "preReleaseVersions", "id": "train", "attributes": {"version": version, "platform": platform}},
        ],
    }


class ProcessingTests(unittest.TestCase):
    def confirm(self, responses):
        with tempfile.TemporaryDirectory() as folder:
            summary = Path(folder) / "summary"
            with (
                patch.dict(os.environ, {**APPLE, "GITHUB_STEP_SUMMARY": str(summary)}),
                patch.object(app_release, "ask", side_effect=responses) as ask,
                patch.object(testflight.time, "sleep") as sleep,
            ):
                testflight.confirm(APP_ID, VERSION, BUILD, attempts=len(responses))
            self.assertEqual(ask.call_count, len(responses))
            self.assertEqual(sleep.call_count, len(responses) - 1)
            for call in ask.call_args_list:
                self.assertFalse(call.kwargs)
                self.assertEqual(len(call.args), 2)
                path = urlsplit(call.args[0])
                self.assertEqual(path.path, "builds")
                params = parse_qs(path.query)
                self.assertEqual(params["filter[app]"], [APP_ID])
                self.assertEqual(params["filter[preReleaseVersion.version]"], [VERSION])
                self.assertEqual(params["filter[preReleaseVersion.platform]"], ["IOS"])
                self.assertEqual(params["filter[version]"], [BUILD])
                self.assertNotIn("filter[processingState]", params)
            report = summary.read_text()
            for expected in (VERSION, BUILD, "VALID"):
                self.assertIn(expected, report)
            self.assertNotIn("PRIVATE KEY", report)

    def test_wait_for_exact_processed_version_after_apple_indexes_the_upload(self):
        self.confirm([{"data": []}, receipt("PROCESSING"), receipt()])

    def test_temporary_apple_errors_do_not_retry_the_upload(self):
        self.confirm([app_release.Refused("busy", 429), app_release.Refused("down", 503), receipt()])
        with self.assertRaisesRegex(app_release.Refused, "denied"):
            self.confirm([app_release.Refused("denied", 403), receipt()])

    def test_offline_read_is_safe_to_retry_and_missing_keys_are_fatal(self):
        with (
            patch.object(app_release.urllib.request, "urlopen", side_effect=TimeoutError),
            self.assertRaises(app_release.Unreachable),
        ):
            app_release.ask("builds", "fake")
        self.confirm([app_release.Unreachable("offline"), receipt()])
        with (
            patch.dict(os.environ, {**dict.fromkeys(APPLE, ""), "GITHUB_EVENT_NAME": "push"}),
            patch.object(app_release, "ask") as read,
            self.assertRaises(SystemExit),
        ):
            testflight.confirm(APP_ID, VERSION, BUILD, attempts=1)
        read.assert_not_called()

    def test_prefix_matches_do_not_confuse_the_exact_build(self):
        data = receipt()
        data["data"].insert(0, receipt(number=BUILD + "2")["data"][0])
        self.confirm([data])

    def test_wrong_receipt_never_confirms(self):
        for change in ({"app": APP_ID + "6"}, {"number": BUILD + "1"}, {"version": VERSION + "1"},
                       {"platform": "MAC_OS"}, {"expired": True}, {"expired": None}):
            with self.subTest(change=change), self.assertRaises(SystemExit):
                self.confirm([receipt(**change)])
        duplicate = receipt()
        duplicate["data"] *= 2
        unrelated = receipt()
        unrelated["included"][1]["id"] = "other"
        wrong_app = receipt()
        wrong_app["included"][0]["attributes"]["bundleId"] += ".extra"
        for broken in [duplicate, unrelated, wrong_app, {"data": [{}]}, {"data": None}, {"data": []}]:
            with self.subTest(broken=broken), self.assertRaises(SystemExit):
                self.confirm([broken])

    def test_rejected_builds_stop_immediately_and_unfinished_processing_is_visible(self):
        for state in ("INVALID", "FAILED", "UNKNOWN"):
            with self.subTest(state=state), self.assertRaises(SystemExit):
                self.confirm([receipt(state), receipt()])
        with self.assertRaisesRegex(SystemExit, "processing"):
            self.confirm([receipt("PROCESSING"), receipt("PROCESSING")])

    def test_invalid_inputs_stop_before_using_any_apple_key(self):
        for values in [(APP_ID, VERSION, ""), ("1\napp=2", VERSION, BUILD), (APP_ID, "../", BUILD)]:
            with patch.object(app_release, "keys") as keys, self.assertRaises(SystemExit):
                testflight.confirm(*values)
            keys.assert_not_called()

    def test_workflow_verifies_the_uploaded_build_in_a_separate_read_only_job(self):
        config = (ROOT / ".github/workflows/iphone-testflight.yml").read_text()
        delivery, confirm = config.split("\n  processing:\n")
        self.assertEqual(delivery.count("bash apps/apple/scripts/testflight.sh"), 1)
        self.assertIn("app: ${{ steps.keys.outputs.app }}", delivery)
        self.assertIn("version: ${{ steps.send.outputs.version }}", delivery)
        self.assertIn("build: ${{ steps.send.outputs.build }}", delivery)
        self.assertIn("needs: [ready, testflight]", confirm)
        self.assertIn("needs.testflight.outputs.version", confirm)
        self.assertIn("needs.testflight.outputs.build", confirm)
        self.assertIn("needs.ready.outputs.app", confirm)
        self.assertIn("python3 -m tools.testflight", confirm)
        for forbidden in ("testflight.sh", "APPLE_CERTIFICATE_KEY", "altool", "archive.sh", "xcode-27"):
            self.assertNotIn(forbidden, confirm)
        for path in ("tools/mobile_auth.py", "tools/site-key.sh", "tools/testflight.py", ".github/workflows/iphone-testflight.yml"):
            self.assertIn(f"      - '{path}'", delivery)
