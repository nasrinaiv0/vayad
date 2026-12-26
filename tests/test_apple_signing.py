"""Vayad's own store certificate. A stand-in for Apple issues real certificates. Apple is never contacted."""
import base64
import io
import os
import plistlib
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest import mock

from tests.test_app_release import APPLE
from tools import app_release, apple_signing

ROOT = Path(__file__).resolve().parents[1]
APP, WIDGETS = "com.nasrinai.vayad", "com.nasrinai.vayad.widgets"


def run(*command, **options):
    return subprocess.run(command, check=True, capture_output=True, **options).stdout


def new_key():
    return run("openssl", "genpkey", "-algorithm", "RSA", "-pkeyopt", "rsa_keygen_bits:2048").decode()


KEY, OTHER = new_key(), new_key()


class Apple:
    """Answers like App Store Connect and remembers every change it was asked for."""

    def __init__(self, folder):
        self.folder, self.certificates, self.profiles, self.changes = Path(folder), [], [], []
        self.ids, self.rights = [APP, WIDGETS], {"com.apple.developer.applesignin": ["Default"]}
        self.full, self.admin = set(), True
        self.authority = self.folder / "authority.pem"
        self.authority.write_text(new_key())

    def issue(self, request, expires="2099-01-01T00:00:00.000+00:00", kind="DISTRIBUTION"):
        file = self.folder / "request.pem"
        file.write_text(request)
        public = self.folder / "public.pem"
        public.write_bytes(run("openssl", "req", "-in", str(file), "-noout", "-pubkey"))
        made = run("openssl", "x509", "-new", "-subj", "/CN=Apple Distribution: Practice", "-force_pubkey", str(public),
                   "-signkey", str(self.authority), "-days", "365", "-outform", "DER")
        self.certificates.append({"id": f"CERT{len(self.certificates)}", "attributes": {
            "certificateContent": base64.b64encode(made).decode(), "expirationDate": expires, "certificateType": kind}})
        return self.certificates[-1]

    def ask(self, path, bearer, body=None, method="GET"):
        if method != "GET":
            self.changes.append((method, path.split("/")[0]))
        if method == "DELETE":
            kind, identity = path.split("/")
            assert kind == "profiles", "A certificate is never revoked"
            self.profiles = [item for item in self.profiles if item["id"] != identity]
            return {}
        if method == "POST":
            data = body["data"]
            if path == "certificates":
                kind = data["attributes"]["certificateType"]
                if kind in self.full:
                    raise app_release.Refused("Apple refused to make certificates: You already have a current Distribution certificate.", 409)
                return {"data": self.issue(data["attributes"]["csrContent"], kind=kind)}
            name = data["attributes"]["name"]
            assert name not in [item["attributes"]["name"] for item in self.profiles], "Apple refuses a second one with this name"
            links = data["relationships"]
            plist = plistlib.dumps({"Name": name, "Entitlements": self.rights})
            self.profiles.append({"id": f"PROFILE{len(self.changes)}", "attributes": {
                "name": name, "uuid": f"UUID-{links['bundleId']['data']['id']}", "profileType": data["attributes"]["profileType"],
                "profileContent": base64.b64encode(b"\x30\x82signed" + plist + b"end").decode()}, "links": links})
            return {"data": self.profiles[-1]}
        if path.startswith("users?"):
            if not self.admin:
                raise app_release.Refused("Apple refused the key.", 403)
            return {"data": [{"id": "someone", "attributes": {"username": "person@example.com"}}]}
        if path.startswith("certificates?"):
            kinds = path.split("filter[certificateType]=")[1].split("&")[0].split(",")
            return {"data": [item for item in self.certificates if item["attributes"]["certificateType"] in kinds]}
        if path.startswith("profiles?"):
            return {"data": self.profiles}
        assert path.startswith("bundleIds?"), path
        return {"data": [{"id": f"ID-{name}", "attributes": {"identifier": name}} for name in self.ids]}


class SigningTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.apple = Apple(folder.name)
        self.app = self.folder / "Vayad.app"
        for bundle, name in ((self.app, APP), (self.app / "PlugIns/VayadWidgets.appex", WIDGETS)):
            bundle.mkdir(parents=True)
            (bundle / "Info.plist").write_bytes(plistlib.dumps({"CFBundleIdentifier": name}))

    def run_tool(self, *arguments, key=KEY):
        with mock.patch.dict(os.environ, {**APPLE, "APPLE_CERTIFICATE_KEY": key}), \
                mock.patch.object(app_release, "ask", self.apple.ask), redirect_stdout(io.StringIO()) as said:
            apple_signing.main(list(arguments))
        self.assertNotIn("PRIVATE KEY", said.getvalue())
        return said.getvalue()

    def prepare(self, **options):
        signing = self.folder / f"signing{len(list(self.folder.glob('signing*')))}"
        signing.mkdir()
        self.run_tool("prepare", str(self.app), str(signing), **options)
        return signing

    def test_nothing_is_asked_without_a_certificate_key(self):
        self.assertIn("Apple keeps", self.run_tool("certificate", key=""))
        self.assertEqual(self.apple.changes, [])

    def test_the_certificate_is_made_once_and_then_reused(self):
        self.run_tool("certificate")
        self.assertEqual(self.apple.changes, [("POST", "certificates")])
        self.run_tool("certificate", key=KEY.replace("\n", " "))
        self.prepare()
        self.assertEqual(self.apple.changes.count(("POST", "certificates")), 1)

    def test_another_apps_certificate_and_an_expired_one_are_left_alone(self):
        with tempfile.TemporaryDirectory() as folder:
            for key, expires in ((OTHER, "2099-01-01T00:00:00.000+00:00"), (KEY, "2020-01-01T00:00:00.000+00:00")):
                file = Path(folder, "key.pem")
                file.write_text(key)
                self.apple.issue(run("openssl", "req", "-new", "-key", str(file), "-subj", "/CN=x").decode(), expires)
        self.run_tool("certificate")
        self.assertEqual(self.apple.changes, [("POST", "certificates")])
        self.assertEqual(len(self.apple.certificates), 3)

    def others(self, *kinds):
        with tempfile.TemporaryDirectory() as folder:
            file = Path(folder, "key.pem")
            file.write_text(OTHER)
            for kind in kinds:
                self.apple.issue(run("openssl", "req", "-new", "-key", str(file), "-subj", "/CN=x").decode(), "2027-03-01T00:00:00.000+00:00", kind)
                self.apple.full.add(kind)

    def test_when_the_first_kind_is_full_the_second_is_made_once_and_reused(self):
        self.others("DISTRIBUTION")
        self.assertIn("iOS Distribution", self.run_tool("certificate"))
        self.assertEqual(self.apple.certificates[-1]["attributes"]["certificateType"], "IOS_DISTRIBUTION")
        self.apple.changes.clear()
        self.prepare()
        self.assertNotIn(("POST", "certificates"), self.apple.changes)
        self.assertEqual(self.apple.profiles[0]["links"]["certificates"]["data"][0]["id"], "CERT1")

    def test_a_full_account_is_explained_with_what_it_holds(self):
        self.others("DISTRIBUTION", "IOS_DISTRIBUTION")
        with self.assertRaises(SystemExit) as stop:
            self.run_tool("certificate")
        self.assertIn("Apple Distribution: 1, until 2027-03-01", str(stop.exception))
        self.assertIn("iOS Distribution: 1, until 2027-03-01", str(stop.exception))
        self.assertEqual(len(self.apple.certificates), 2)

    def test_another_refusal_is_not_hidden_by_a_second_try(self):
        with mock.patch.object(self.apple, "ask", side_effect=app_release.Refused("Apple refused the key.", 403)), \
                self.assertRaises(SystemExit) as stop:
            self.run_tool("certificate")
        self.assertIn("refused the key", str(stop.exception))

    def test_without_its_own_key_the_job_says_what_apple_allows(self):
        self.others("DISTRIBUTION")
        said = self.run_tool("certificate", key="")
        self.assertIn("Admin access: yes", said)
        self.assertIn("Apple Distribution: 1, until 2027-03-01", said)
        self.assertIn("iOS Distribution: none", said)
        self.assertNotIn("person@example.com", said)
        self.apple.admin = False
        said = self.run_tool("certificate", key="")
        self.assertIn("::warning", said)
        self.assertIn("Admin", said)

    def test_the_app_and_its_widgets_get_store_profiles_for_this_certificate(self):
        self.prepare()
        signing = self.prepare()  # The next build replaces its own profiles.
        self.assertEqual([item["attributes"]["profileType"] for item in self.apple.profiles], ["IOS_APP_STORE"] * 2)
        for item in self.apple.profiles:
            self.assertEqual(item["links"]["certificates"]["data"], [{"type": "certificates", "id": "CERT0"}])
        with mock.patch.dict(os.environ, {"APPLE_TEAM_ID": "TEAM123456"}):
            options = plistlib.loads(app_release.export_options("upload", "TEAM123456", signing))
        self.assertEqual(options["signingStyle"], "manual")
        made = run("openssl", "x509", "-inform", "DER", "-noout", "-fingerprint", "-sha1",
                   input=base64.b64decode(self.apple.certificates[0]["attributes"]["certificateContent"])).decode()
        self.assertEqual(options["signingCertificate"], made.split("=")[1].strip().replace(":", ""), "Xcode uses exactly this one")
        self.assertEqual(options["provisioningProfiles"], {APP: f"Vayad GitHub {APP}", WIDGETS: f"Vayad GitHub {WIDGETS}"})
        self.assertEqual({file.name for file in signing.glob("*.mobileprovision")}, {f"{APP}.mobileprovision", f"{WIDGETS}.mobileprovision"})

    def test_someone_elses_profile_is_never_removed(self):
        for name in ("Movo Store", f"Vayad GitHub {APP}.other"):
            self.apple.profiles.append({"id": name, "attributes": {"name": name}})
        self.prepare()
        self.prepare()
        self.assertEqual([item["id"] for item in self.apple.profiles][:2], ["Movo Store", f"Vayad GitHub {APP}.other"])

    def test_the_packed_key_opens_and_belongs_to_the_certificate(self):
        signing = self.prepare()
        password = f"file:{signing / 'password'}"
        key = run("openssl", "pkcs12", "-in", str(signing / "distribution.p12"), "-passin", password, "-nodes", "-nocerts")
        self.assertEqual(run("openssl", "pkey", "-pubout", input=key), run("openssl", "pkey", "-pubout", input=KEY.encode()))
        self.assertFalse(list(signing.glob("*.pem")), "The open key is never left on disk")

    def test_an_unknown_app_id_and_a_wrong_key_are_explained(self):
        self.apple.ids.remove(WIDGETS)
        with self.assertRaises(SystemExit) as stop:
            self.prepare()
        self.assertIn(WIDGETS, str(stop.exception))
        self.assertEqual(self.apple.changes, [])
        for wrong in ("SECRET-VALUE", APPLE["APP_STORE_CONNECT_PRIVATE_KEY"]):
            with self.assertRaises(SystemExit) as stop:
                self.run_tool("certificate", key=wrong)
            self.assertIn("APPLE_CERTIFICATE_KEY", str(stop.exception))
            self.assertNotIn("SECRET-VALUE", str(stop.exception))

    def test_a_missing_permission_is_named_before_signing(self):
        script = str(ROOT / "apps/apple/scripts/check_entitlements.py")
        for extension in self.app.glob("PlugIns/*"):
            for file in extension.iterdir():
                file.unlink()
            extension.rmdir()
        signing = self.prepare()
        wanted = plistlib.loads((ROOT / "apps/apple/SignIn-iOS.entitlements").read_bytes())
        for rights, passes in ((wanted, True), ({}, False)):
            self.apple.rights = rights
            signing = self.prepare()
            done = subprocess.run([sys.executable, script, "--profiles", str(signing), str(self.app)], capture_output=True, text=True, check=False)
            self.assertEqual(done.returncode == 0, passes, done.stderr)
        self.assertIn("Sign in with Apple", done.stderr)
        self.assertIn(APP, done.stderr)


if __name__ == "__main__":
    unittest.main()
