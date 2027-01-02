"""Run the actual upload script, isolated from Apple. Only the two Apple tools and macOS signing are simulated."""
import shutil
import subprocess
import tempfile
import unittest
import zipfile
from pathlib import Path

from tests.apple_package import ROOT, Package, update
from tests.test_app_release import APPLE


class UploadTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.package = Package(self.root)
        self.log = self.root / "calls"
        self.script = self.root / "apps/apple/scripts/testflight.sh"
        for path in ("apps/apple/scripts/testflight.sh", "apps/apple/scripts/check_entitlements.py", "apps/apple/SignIn-iOS.entitlements",
                     "apps/apple/VayadWidgets/VayadWidgets.entitlements", "apps/apple/Vayad/PrivacyInfo.xcprivacy",
                     "tools/app_release.py", "tools/mobile_auth.py"):
            target = self.root / path
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy(ROOT / path, target)
        self.archive = self.root / "apps/apple/build/Vayad.xcarchive/Products/Applications/Vayad.app"
        shutil.copytree(self.package.app, self.archive)
        self.package.tool("xcodebuild", """
[[ $1 == -exportArchive && -z ${APP_STORE_CONNECT_PRIVATE_KEY:-} ]]
echo export >> "$RUNNER_TEMP/calls"
while [[ $1 != -exportPath ]]; do shift; done
mkdir -p "$2"
cp "$RUNNER_TEMP/device.ipa" "$2/Vayad.ipa"
""")
        self.package.tool("xcrun", """
[[ $1 == altool && $3 == -f && -f $4 && $5 == -t && $6 == ios ]]
[[ $7 == --apiKey && $8 == "$APP_STORE_CONNECT_KEY_ID" && $9 == --apiIssuer && ${10} == "$APP_STORE_CONNECT_ISSUER_ID" ]]
[[ -s "$API_PRIVATE_KEYS_DIR/AuthKey_$8.p8" && -z ${APP_STORE_CONNECT_PRIVATE_KEY:-} ]]
printf '%s %s\\n' "$2" "$(shasum -a 256 "$4")" >> "$RUNNER_TEMP/calls"
if [[ $2 == --upload-app && $MODE == disconnected ]]; then exit 1; fi
if [[ $2 == --validate-app ]]; then
  case $MODE in
    denied) exit 2 ;;
    changed) echo different >> "$4" ;;
  esac
fi
""")

    def attempt(self, mode="ok", **changes):
        with zipfile.ZipFile(self.root / "device.ipa", "w") as archive:
            for path in self.package.app.rglob("*"):
                if path.is_file():
                    archive.write(path, path.relative_to(self.root))
        env = {**self.package.env, **APPLE, "MODE": mode, **changes}
        result = subprocess.run(["bash", str(self.script)], cwd=self.root, env=env, capture_output=True, text=True, check=False)
        self.assertNotIn("BEGIN PRIVATE KEY", result.stdout + result.stderr)
        self.assertFalse(list(self.root.glob("testflight.*")), "Private scratch files must be removed, even on failure")
        calls = self.log.read_text().splitlines() if self.log.exists() else []
        return result, calls

    def test_same_ipa_is_exported_once_checked_validated_and_delivered(self):
        outputs, summary = self.root / "outputs", self.root / "summary"
        result, calls = self.attempt(GITHUB_OUTPUT=str(outputs), GITHUB_STEP_SUMMARY=str(summary), GITHUB_SHA="a" * 40)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(outputs.read_text(), "version=0.1.0\nbuild=107.1\n")
        self.assertIn("a" * 40, summary.read_text())
        self.assertIn(calls[2].split()[1], summary.read_text())
        self.assertEqual([call.split()[0] for call in calls], ["export", "--validate-app", "--upload-app"])
        self.assertEqual(calls[1].split(maxsplit=1)[1], calls[2].split(maxsplit=1)[1])
        self.assertIn(calls[2].split()[1], result.stdout)

    def test_validation_failure_or_changed_file_never_uploads(self):
        for reason in ("denied", "changed"):
            with self.subTest(reason=reason):
                outputs = self.root / "outputs"
                result, calls = self.attempt(reason, GITHUB_OUTPUT=str(outputs))
                self.assertNotEqual(result.returncode, 0)
                self.assertFalse(outputs.exists())
                self.assertEqual([call.split()[0] for call in calls], ["export", "--validate-app"])
                self.log.unlink()

    def test_a_lost_upload_response_cannot_publish_a_receipt_or_try_again(self):
        outputs = self.root / "outputs"
        result, calls = self.attempt("disconnected", GITHUB_OUTPUT=str(outputs))
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual([call.split()[0] for call in calls], ["export", "--validate-app", "--upload-app"])
        self.assertFalse(outputs.exists())

    def test_wrong_public_configuration_stops_before_apple(self):
        update(self.package.app / "Info.plist", VayadAuthKey="wrong")
        result, calls = self.attempt()
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(calls, ["export"])

    def test_unchecked_archive_stops_before_export(self):
        result, calls = self.attempt(BUILD="987.2")
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(calls, [])

    def test_bad_key_id_cannot_name_a_key_file(self):
        result, calls = self.attempt(APP_STORE_CONNECT_KEY_ID="../other")
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(calls, [])
