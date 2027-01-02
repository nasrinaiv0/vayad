"""The app builds for TestFlight and Google Play. No Apple or Google service is contacted."""
import base64
import io
import json
import os
import plistlib
import re
import shutil
import subprocess
import tempfile
import unittest
import urllib.error
import zipfile
from contextlib import redirect_stdout
from pathlib import Path
from typing import ClassVar
from unittest import mock

from tests.apple_package import Package, save, update
from tools import app_release

ROOT = Path(__file__).resolve().parents[1]
ISSUER = "00000000-0000-4000-8000-000000000000"
PEM = subprocess.run(["openssl", "genpkey", "-algorithm", "EC", "-pkeyopt", "ec_paramgen_curve:P-256"],
                     check=True, capture_output=True, text=True).stdout
APPLE = {"APP_STORE_CONNECT_ISSUER_ID": ISSUER, "APP_STORE_CONNECT_KEY_ID": "ABCDE12345", "APP_STORE_CONNECT_PRIVATE_KEY": PEM}


def unpad(text):
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def der(raw):
    """The two numbers of a raw signature, written the way openssl reads them."""
    parts = b""
    for half in (raw[:32], raw[32:]):
        number = half.lstrip(b"\0")
        number = b"\0" + number if number[0] & 0x80 else number
        parts += bytes((2, len(number))) + number
    return bytes((0x30, len(parts))) + parts


class AppleKeyTests(unittest.TestCase):
    def test_apple_can_check_the_signed_token(self):
        for _ in range(20):  # Some signatures have shorter numbers inside.
            head, body, signature = app_release.token(APPLE, 1_800_000_000).split(".")
            self.assertEqual(json.loads(unpad(head)), {"alg": "ES256", "kid": "ABCDE12345", "typ": "JWT"})
            claims = json.loads(unpad(body))
            self.assertEqual((claims["iss"], claims["aud"]), (ISSUER, "appstoreconnect-v1"))
            self.assertLessEqual(claims["exp"] - claims["iat"], 1200)
            raw = unpad(signature)
            self.assertEqual(len(raw), 64)
            with tempfile.TemporaryDirectory() as folder:
                key, proof = Path(folder, "key.pem"), Path(folder, "signature")
                key.write_text(PEM)
                proof.write_bytes(der(raw))
                subprocess.run(["openssl", "dgst", "-sha256", "-prverify", str(key), "-signature", str(proof)],
                               input=f"{head}.{body}".encode(), check=True, capture_output=True)

    def test_a_key_that_lost_its_line_breaks_still_works(self):
        for pasted in (PEM.replace("\n", " "), PEM.replace("\n", ""), "\n  " + PEM.replace("\n", "\r\n") + "\n"):
            self.assertEqual(app_release.private_key(pasted), PEM)
        with self.assertRaises(SystemExit) as wrong:
            app_release.private_key("SECRET-VALUE")
        self.assertNotIn("SECRET-VALUE", str(wrong.exception))


class ReadyTests(unittest.TestCase):
    def ready(self, command, env, answers=None, event="workflow_dispatch"):
        with tempfile.TemporaryDirectory() as folder:
            output = Path(folder, "output")
            output.touch()
            clean = {name: "" for name in (*app_release.APPLE, *app_release.ANDROID)}
            fake = mock.Mock(side_effect=answers)
            with mock.patch.dict(os.environ, {**clean, **env, "GITHUB_OUTPUT": str(output), "GITHUB_EVENT_NAME": event}), \
                    mock.patch.object(app_release, "ask", fake), redirect_stdout(io.StringIO()) as said:
                os.environ.pop("GITHUB_STEP_SUMMARY", None)
                try:
                    command()
                    error = None
                except SystemExit as stop:
                    error = str(stop)
            return output.read_text(), error, said.getvalue()

    APP: ClassVar = {"data": [{"id": "1", "attributes": {"bundleId": "com.nasrinai.vayad"}}]}
    IDS: ClassVar = {"data": [{"attributes": {"identifier": "com.nasrinai.vayad.widgets", "seedId": "WRONG00000"}},
                    {"attributes": {"identifier": "com.nasrinai.vayad", "seedId": "TEAM123456"}}]}

    def test_a_working_key_gives_the_team(self):
        output, error, _ = self.ready(app_release.iphone_ready, APPLE, [self.APP, self.IDS])
        self.assertIsNone(error)
        self.assertEqual(output, "ready=true\nteam=TEAM123456\napp=1\n")

    def test_testflight_cannot_pass_a_merge_without_its_keys_or_its_app(self):
        output, error, said = self.ready(app_release.iphone_ready, {}, event="push")
        self.assertEqual(output, "")
        self.assertNotIn("::notice", said)
        self.assertIn("APP_STORE_CONNECT_KEY_ID", error)
        for bad in (self.APP["data"] * 2, [{**self.APP["data"][0], "id": "1\nwrong=true"}]):
            output, error, _ = self.ready(app_release.iphone_ready, APPLE, [{"data": bad}, self.IDS], event="push")
            self.assertEqual(output, "")
            self.assertIsNotNone(error)

    def test_android_merge_before_setup_is_quiet_and_a_button_press_names_the_missing_keys(self):
        output, error, said = self.ready(app_release.android_ready, {}, event="push")
        self.assertIsNone(error)
        self.assertEqual(output, "ready=false\n")
        self.assertIn("::notice", said)
        for command, names in ((app_release.iphone_ready, app_release.APPLE), (app_release.android_ready, app_release.ANDROID)):
            output, error, _ = self.ready(command, {})
            self.assertEqual(output, "")
            for name in names:
                self.assertIn(name, error)

    def test_one_missing_value_is_named(self):
        _, error, _ = self.ready(app_release.iphone_ready, {**APPLE, "APP_STORE_CONNECT_KEY_ID": ""})
        self.assertIn("APP_STORE_CONNECT_KEY_ID", error)
        self.assertNotIn("APP_STORE_CONNECT_ISSUER_ID", error)

    def test_an_app_missing_from_app_store_connect_is_explained(self):
        _, error, _ = self.ready(app_release.iphone_ready, APPLE, [{"data": []}])
        self.assertIn("App Store Connect has no app", error)
        # Apple also returns apps whose ID only starts the same.
        other = {"data": [{"attributes": {"bundleId": "com.nasrinai.vayad.other"}}]}
        self.assertIn("App Store Connect has no app", self.ready(app_release.iphone_ready, APPLE, [other])[1])
        self.assertIn("Team ID", self.ready(app_release.iphone_ready, APPLE, [self.APP, {"data": []}])[1])

    def test_a_refused_key_is_explained_without_showing_it(self):
        for code, words in ((401, "didn’t accept"), (403, "Admin"), (500, "500")):
            refused = urllib.error.HTTPError("https://api.appstoreconnect.apple.com", code, "no", {}, io.BytesIO(b"{}"))
            with mock.patch.object(app_release.urllib.request, "urlopen", side_effect=refused), \
                    self.assertRaises(SystemExit) as stop:
                app_release.ask("apps", "TOKEN-VALUE")
            self.assertIn(words, str(stop.exception))
            self.assertNotIn("TOKEN-VALUE", str(stop.exception))
            self.assertEqual(stop.exception.status, code)

    @unittest.skipUnless(shutil.which("keytool") and shutil.which("jarsigner"), "Needs Java")
    def test_the_upload_key_is_made_checked_and_signs_the_bundle(self):
        with tempfile.TemporaryDirectory() as folder:
            home = Path(folder, "key")
            made = subprocess.run(["bash", str(ROOT / "apps/android/scripts/make-upload-key.sh"), str(home)],
                                  check=True, capture_output=True, text=True)
            secret, password = (home / "ANDROID_UPLOAD_KEY.txt").read_text().strip(), (home / "ANDROID_UPLOAD_KEY_PASSWORD.txt").read_text().strip()
            self.assertGreaterEqual(len(password), 32)
            self.assertNotIn(password, made.stdout + made.stderr)
            for file in home.iterdir():
                self.assertEqual(file.stat().st_mode & 0o077, 0, file.name)
            again = subprocess.run(["bash", str(ROOT / "apps/android/scripts/make-upload-key.sh"), str(home)], capture_output=True, text=True, check=False)
            self.assertNotEqual(again.returncode, 0, "An existing key is never replaced")
            self.assertEqual((home / "ANDROID_UPLOAD_KEY.txt").read_text().strip(), secret)

            keys = {"ANDROID_UPLOAD_KEY": secret, "ANDROID_UPLOAD_KEY_PASSWORD": password}
            self.assertEqual(self.ready(app_release.android_ready, keys)[:2], ("ready=true\n", None))
            _, error, _ = self.ready(app_release.android_ready, {**keys, "ANDROID_UPLOAD_KEY_PASSWORD": "wrong-password"})
            self.assertIn("couldn’t be opened", error)

            bundle, signed = Path(folder, "in.aab"), Path(folder, "Vayad.aab")
            with zipfile.ZipFile(bundle, "w") as archive:
                archive.writestr("base/manifest/AndroidManifest.xml", "x")
            sign = ["bash", str(ROOT / "apps/android/scripts/sign.sh"), str(bundle), str(signed)]
            # Copying a whole file on a phone also copies the line break at its end.
            pasted = {name: value + "\n" for name, value in keys.items()}
            subprocess.run(sign, check=True, capture_output=True, env={**os.environ, **pasted, "RUNNER_TEMP": folder})
            with zipfile.ZipFile(signed) as archive:
                self.assertTrue({"META-INF/UPLOAD.SF", "META-INF/UPLOAD.RSA"} <= set(archive.namelist()))
            self.assertEqual(list(Path(folder).glob("*.p12")), [], "The key leaves the machine's disk")


class PackageTests(unittest.TestCase):
    def test_the_export_never_changes_the_build_number(self):
        for destination in ("export", "upload"):
            options = plistlib.loads(app_release.export_options(destination, "TEAM123456"))
            self.assertEqual(options, {"method": "app-store-connect", "destination": destination, "teamID": "TEAM123456",
                                       "signingStyle": "automatic", "uploadSymbols": True, "manageAppVersionAndBuildNumber": False})
        for wrong in (("export", ""), ("export", "team"), ("somewhere", "TEAM123456")):
            with self.assertRaises(SystemExit):
                app_release.export_options(*wrong)

    def check(self, signed, *flags, widget=None):
        """Exercise the real check with the complete app and widget."""
        with tempfile.TemporaryDirectory() as folder:
            package = Package(folder)
            file = package.signature(package.app)
            if signed is None:
                file.write_bytes(b"")
            elif "--store" in flags:
                update(file, **signed)
            else:
                save(file, signed)
            if widget is not None:
                save(package.signature(package.widget), widget)
            return package.check(*flags)

    def test_an_app_that_lost_sign_in_with_apple_is_never_uploaded(self):
        wanted = plistlib.loads((ROOT / "apps/apple/SignIn-iOS.entitlements").read_bytes())
        self.assertEqual(self.check(wanted).returncode, 0)
        self.assertEqual(self.check(wanted, "--store").returncode, 0)
        for lost in (None, {}, {**wanted, "com.apple.developer.applesignin": []}):
            result = self.check(lost)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("signature" if lost is None else "com.apple.developer.applesignin", result.stderr)
        self.assertIn("debug", self.check({**wanted, "get-task-allow": True}, "--store").stderr)
        unknown = self.check(wanted, widget={})
        self.assertNotEqual(unknown.returncode, 0)
        self.assertIn("VayadWidgets", unknown.stderr)


class WorkflowTests(unittest.TestCase):
    def test_store_keys_reach_only_main_and_only_the_steps_that_need_them(self):
        for name, jobs in (("iphone-testflight.yml", 3), ("android-aab.yml", 3)):
            workflow = (ROOT / ".github/workflows" / name).read_text()
            for forbidden in ("pull_request", "workflow_run", "self-hosted", "xlarge", "write", "continue-on-error"):
                self.assertNotIn(forbidden, workflow, name)
            self.assertIn("  push:\n    branches: [main]\n", workflow)
            self.assertIn("  workflow_dispatch:\n", workflow)
            self.assertIn("if: github.event.repository.private == false && github.ref == 'refs/heads/main'", workflow)
            self.assertIn("permissions:\n  contents: read\n", workflow)
            self.assertIn("  cancel-in-progress: false\n", workflow)
            for action in re.findall(r"uses: (\S+)", workflow):
                self.assertRegex(action, r"^actions/[\w-]+@[a-f0-9]{40}$")
            blocks = re.split(r"(?m)^  (?=[a-z]+:$)", workflow.split("\njobs:\n")[1])[1:]
            self.assertEqual(len(blocks), jobs)
            for block in blocks:
                self.assertEqual("secrets." in block, "environment: app-stores" in block, block.split(":")[0])
                # Keys are set on single steps, never for a whole job.
                self.assertNotIn("secrets.", block.split("    steps:\n")[0])

    def test_a_change_to_any_file_the_iphone_app_takes_in_starts_its_build(self):
        paths = re.findall(r"(?m)^      - '([^!'][^']*)'$", (ROOT / ".github/workflows/iphone-testflight.yml").read_text())
        app = (ROOT / "apps/apple/project.yml").read_text().split("\n  VayadTests:\n")[0]
        taken = set(re.findall(r"path: \.\./\.\./(\S+)", app))
        self.assertTrue(taken)
        for file in sorted(taken):
            self.assertTrue(any(file == path or path.endswith("/**") and file.startswith(path[:-2]) for path in paths), file)

    def test_the_android_code_is_built_without_the_key(self):
        workflow = (ROOT / ".github/workflows/android-aab.yml").read_text()
        build = workflow.split("\n  build:\n")[1].split("\n  sign:\n")[0]
        self.assertIn("npm ci", build + (ROOT / "apps/android/scripts/prepare-sdk.sh").read_text())
        self.assertNotIn("secrets.", build)
        self.assertNotIn("environment:", build)
        self.assertIn("archive: false", workflow.split("\n  sign:\n")[1])

    def test_the_iphone_app_is_checked_before_it_is_uploaded(self):
        script = (ROOT / "apps/apple/scripts/testflight.sh").read_text()
        order = [script.index(step) for step in ("xcodebuild -exportArchive", "mobile_auth.py apple", "check_entitlements.py --store",
                                                     "deliver --validate-app", "deliver --upload-app")]
        self.assertEqual(order, sorted(order))
        self.assertLess(script.index("check_entitlements.py --profiles"), script.index("xcodebuild -exportArchive"))
        self.assertIn("bash apps/apple/scripts/archive.sh", (ROOT / ".github/workflows/mobile-verification.yml").read_text())
        self.assertIn("CODE_SIGNING_ALLOWED=NO", (ROOT / "apps/apple/scripts/archive.sh").read_text())

    def test_each_android_build_has_its_own_number(self):
        gradle = (ROOT / "apps/android/android/app/build.gradle").read_text()
        self.assertIn("providers.gradleProperty('vayadBuild').getOrElse('1').toInteger()", gradle)
        self.assertIn("-PvayadBuild=", (ROOT / ".github/workflows/android-aab.yml").read_text())


if __name__ == "__main__":
    unittest.main()
