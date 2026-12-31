"""Native sign-in packaging and CI navigation checks on synthetic inputs."""
import json
import os
import plistlib
import shutil
import subprocess
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PREFLIGHT = ROOT / "tools/mobile_auth.py"
CONTROLS = ROOT / "apps/android/scripts/public_controls.py"
KEY = "sb_publishable_synthetic-only"
ORIGIN = "https://vayad.nasrinai.com"


class MobileAccessTests(unittest.TestCase):
    def run_check(self, script: Path, *args: str, key: str = KEY,
                  origin: str = ORIGIN) -> subprocess.CompletedProcess[str]:
        run = subprocess.run([sys.executable, str(script), *args], check=False, capture_output=True, text=True,
                             env={"PATH": os.environ["PATH"], "VAYAD_AUTH_KEY": key,
                                  "VAYAD_API_BASE_URL": origin})
        self.assertNotIn(KEY, run.stdout + run.stderr)
        self.assertNotIn("sb_secret", run.stdout + run.stderr)
        return run

    def test_public_only_auth_input_and_manual_archive(self):
        self.assertEqual(self.run_check(PREFLIGHT, "apple").returncode, 0)
        for origin in ("", "https://staging.example.test", "https://vayad.nasrinai.com.example.test", ORIGIN + "/"):
            self.assertNotEqual(self.run_check(PREFLIGHT, "apple", origin=origin).returncode, 0)
        for key in ["", "sb_secret_test", "sb_publishable_", "sb_publishable_α", KEY + "\n", KEY + " extra"]:
            self.assertNotEqual(self.run_check(PREFLIGHT, "apple", key=key).returncode, 0)
        workflow = (ROOT / "codemagic.yaml").read_text().split("  apple-ios-archive:", 1)[1]
        self.assertLess(workflow.index("mobile_auth.py apple"), workflow.index("xcode-project use-profiles"))
        self.assertIn("VAYAD_AUTH_KEY=$VAYAD_AUTH_KEY", workflow)
        self.assertIn('mobile_auth.py apple "${packages[0]}"', workflow)

    def test_embedded_sign_in_configuration_cannot_be_missing_or_from_another_build(self):
        with tempfile.TemporaryDirectory() as tmp:
            package = Path(tmp) / "app.ipa"
            metadata = {"VayadAuthKey": KEY, "VayadAPIBaseURL": ORIGIN, "CFBundleIdentifier": "com.nasrinai.vayad"}
            for override in [{}, {"VayadAuthKey": KEY + "x"}, {"VayadAuthKey": "$(VAYAD_AUTH_KEY)"},
                             {"VayadAPIBaseURL": "https://example.test"}, {"CFBundleIdentifier":"unrelated"}]:
                with zipfile.ZipFile(package, "w") as archive:
                    archive.writestr("Payload/Vayad.app/Info.plist", plistlib.dumps({**metadata, **override}))
                result = self.run_check(PREFLIGHT, "apple", str(package))
                self.assertEqual(result.returncode == 0, not override, result.stderr)

    def test_android_sign_in_package_requires_the_public_config_and_client(self):
        with tempfile.TemporaryDirectory() as tmp:
            for suffix, root in [("aab","base/"), ("apk","")]:
                path = Path(tmp) / ("app." + suffix)
                assets = root + "assets/public/"
                for valid, config, js in [(True, KEY, "`" + KEY + "`"), (True, KEY, json.dumps(KEY)),
                                          (False, KEY, json.dumps(KEY + "extra")), (False, KEY, ""), (False, "", KEY),
                                          (False, "sb_secret_test", KEY), (False, KEY + "x", KEY)]:
                    with zipfile.ZipFile(path, "w") as z:
                        z.writestr(assets + "index.html", '<meta name="viewport" content="width=device-width, viewport-fit=contain">')
                        if config:
                            z.writestr(assets + "vayad-auth.json", json.dumps({"publishable": config}))
                        z.writestr(assets + "assets/index-fake.js", js)
                    result = self.run_check(PREFLIGHT, "android", str(path))
                    self.assertEqual(result.returncode == 0, valid, result.stderr)

    def test_android_controls_exclude_explanatory_text_and_disabled_targets(self):
        def node(text: str, clickable: bool = True, enabled: bool = True) -> str:
            return (f'<node package="com.nasrinai.vayad.debug" text="{text}" clickable="{str(clickable).lower()}" '
                    f'enabled="{str(enabled).lower()}" bounds="[20,100][160,180]"/>')

        with tempfile.TemporaryDirectory() as tmp:
            window = Path(tmp) / "window.xml"
            for valid, sign_in in [(False, ""), (False, node("Sign in", False)), (False, node("Sign in", True, False)),
                                   (True, node("Sign in"))]:
                window.write_text("<hierarchy>" + node("Sign in to create an invoice.", False) + sign_in +
                                  "</hierarchy>")
                result = self.run_check(CONTROLS, str(window), "welcome")
                self.assertEqual(result.returncode == 0, valid)
                if valid:
                    self.assertEqual(result.stdout.strip(), "90 140")

            intro = node("Introduction to Vayad", False) + node("Scene 1 of 5", False)
            progress = node("Vayad introduction, scene 2 of 5", False)
            immersive_prompt = node("Viewing full screen", False).replace("com.nasrinai.vayad.debug", "com.android.systemui")
            for valid, content in [
                (False, progress + immersive_prompt),
                (False, node("Vayad introduction, scene 6 of 5", False)),
                (False, progress + node("Sign in")), (False, progress + node("Play with sound")),
                (True, progress), (True, node("Vayad introduction, scene 4 of 5, 80%", False)),
                (False, node("Skip") + node("Play with sound")), (False, intro + node("Without sound")),
                (False, intro + node("Skip")), (False, node("Scene 1 of 5", False)), (False, intro + node("Create an invoice")),
                (False, intro), (True, node("Vayad introduction, scene 5 of 5", False)),
            ]:
                window.write_text("<hierarchy>" + content + "</hierarchy>")
                result = self.run_check(CONTROLS, str(window), "film")
                self.assertEqual(result.returncode == 0, valid)
                if valid:
                    self.assertEqual(result.stdout.strip(), "playing")

            code = node("Email me a sign-in code")
            google, apple = node("Continue with Google"), node("Continue with Apple")
            buttons = code + google + apple
            for valid, content in [
                (False, ""), (False, code), (False, google + apple),
                (False, code + google), (False, code + apple),
                (False, buttons + node("Use a password")), (False, buttons + node("Continue as guest")),
                (False, buttons + node("Create an invoice")), (True, buttons),
            ]:
                window.write_text("<hierarchy>" + node("Sign in to Vayad", False) + content + "</hierarchy>")
                result = self.run_check(CONTROLS, str(window), "signin")
                self.assertEqual(result.returncode == 0, valid)

    def test_android_reads_only_live_button_targets_and_never_logs_screen_contents(self):
        package = 'package="com.nasrinai.vayad.debug"'
        button = f'<node {package} class="android.widget.Button" clickable="true" enabled="true" bounds="[5,8][21,28]">'
        label = f'<node {package} enabled="true" text="Email me a sign-in code"/>'
        heading = f'<node {package} text="Sign in to Vayad"/>'
        for provider in ("Continue with Apple", "Continue with Google"):
            heading += button + label.replace("Email me a sign-in code", provider) + '</node>'
        with tempfile.TemporaryDirectory() as tmp:
            window = Path(tmp) / "window.xml"
            for valid, action in [
                (True, button + label + '</node>'),
                (False, button.replace("Button", "WebView") + label + '</node>'),
                (False, button.replace('enabled="true"', 'enabled="false"') + label + '</node>'),
                (False, button + label.replace('vayad.debug', 'unrelated') + '</node>'),
                (False, button.replace('[21,28]', '[5,28]') + label + '</node>'),

            ]:
                window.write_text('<hierarchy>' + heading + action + f'<node {package} text="private@host.invalid"/></hierarchy>')
                result = self.run_check(CONTROLS, str(window), "signin")
                self.assertEqual(result.returncode == 0, valid, result.stderr)
                self.assertNotIn("private@host.invalid", result.stdout + result.stderr)
                if valid:
                    self.assertEqual(result.stdout.strip(), "ready")
            window.write_text("No UI dump")
            result = self.run_check(CONTROLS, str(window), "signin")
            self.assertNotEqual(result.returncode, 0)
            self.assertNotIn("Traceback", result.stderr)

    def test_android_taps_only_after_the_same_target_is_read_twice(self):
        def welcome(x: int) -> str:
            nodes = "".join(
                f'<node package="com.nasrinai.vayad.debug" text="{text}" clickable="{click}" enabled="true" bounds="[{x},100][{x + 20},180]"/>'
                for text, click in [("Sign in to create an invoice.", "false"), ("Sign in", "true")])
            return f"<hierarchy>{nodes}</hierarchy>"

        # A tap during an entrance transition can land as a long press on a slow emulator.
        for frames, reads, target in [([20, 20], 2, "30 140"), ([20, 40, 40], 3, "50 140"),
                                      ([20, None, 20, 20], 4, "30 140"), ([20, 40] * 6, 12, None)]:
            with self.subTest(frames=frames), tempfile.TemporaryDirectory() as tmp:
                base = Path(tmp)
                for i, x in enumerate(frames, 1):
                    (base / f"{i}.xml").write_text("" if x is None else welcome(x))
                adb = base / "adb"
                adb.write_text('#!/bin/bash\nif [[ "$1" == shell ]]; then n=$(cat "$RUNNER_TEMP/n" 2>/dev/null || echo 0); '
                               'echo $((n+1)) > "$RUNNER_TEMP/n"; else cat "$RUNNER_TEMP/$(cat "$RUNNER_TEMP/n").xml"; fi\n')
                adb.chmod(0o755)
                run = subprocess.run(["bash", "-c", "set -euo pipefail; sleep() { :; }; source apps/android/scripts/screens.sh; wait_for_screen welcome"],
                                     check=False, cwd=ROOT, capture_output=True, text=True,
                                     env={"PATH": f"{base}:{os.environ['PATH']}", "RUNNER_TEMP": tmp})
                self.assertEqual((run.stdout.strip() or None, (base / "n").read_text().strip() if (base / "n").exists() else None),
                                 (target, str(reads)), run.stderr)
                self.assertEqual(run.returncode == 0, target is not None)

    def test_android_packaging_keeps_system_controls_clear_of_app_and_public_pages(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = Path(tmp)
            android = repo / "apps/android"
            script = android / "scripts/sync_web.py"
            script.parent.mkdir(parents=True)
            shutil.copy(ROOT / "apps/android/scripts/sync_web.py", script)
            shutil.copy(ROOT / "vercel.json", repo)
            for slug in ["", "privacy", "terms", "retention", "support", "delete-account"]:
                index = repo / "dist" / slug / "index.html"
                index.parent.mkdir(parents=True, exist_ok=True)
                index.write_text('<head><meta name="viewport" content="width=device-width,viewport-fit=cover"></head>')
            result = self.run_check(script)
            self.assertEqual(result.returncode, 0, result.stderr)
            docs = list((android / "www").rglob("index.html"))
            self.assertEqual(len(docs), 6)
            for doc in docs:
                self.assertIn("viewport-fit=contain, minimum-scale=1, maximum-scale=1, user-scalable=no", doc.read_text())
                self.assertIn("Content-Security-Policy", doc.read_text())
                self.assertNotIn("viewport-fit=cover", doc.read_text())
                self.assertIn("viewport-fit=cover", (repo / "dist" / doc.relative_to(android / "www")).read_text())

    def test_android_emulator_starts_inside_a_loopback_only_network(self):
        workflow = (ROOT / ".github/workflows/mobile-verification.yml").read_text().split("  android:", 1)[1]
        emulator = workflow.split("  browsers:", 1)[0]
        self.assertLess(emulator.index("unshare --net"), emulator.index("apps/android/scripts/emulator-smoke.sh"))
        smoke = (ROOT / "apps/android/scripts/emulator-smoke.sh").read_text()
        self.assertLess(smoke.index("ip -o link show"), smoke.index("adb start-server"))
        self.assertLess(smoke.index("ip -6 route show default"), smoke.index("adb start-server"))
