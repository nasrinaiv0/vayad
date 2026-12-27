"""A tiny local release package. No customer records, developer account or platform credentials."""
import os
import plistlib
import subprocess
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
APP, WIDGET = "com.nasrinai.vayad", "com.nasrinai.vayad.widgets"
TEAM = "TEAM123456"
AUTH = "sb_publishable_for_local_package_checks"
API = "https://vayad.nasrinai.com"
BUILD = "107.1"


def save(file, obj):
    file.write_bytes(plistlib.dumps(obj, fmt=plistlib.FMT_BINARY))


def update(file, **changes):
    save(file, {**plistlib.loads(file.read_bytes()), **changes})


class Package:
    def __init__(self, root):
        self.folder = Path(root)
        self.app = self.folder / "Payload/Vayad.app"
        self.widget = self.app / "PlugIns/VayadWidgets.appex"
        self.profiles = self.folder / "profiles"
        self.profiles.mkdir()
        self.env = {"PATH": f"{self.folder}:{os.environ['PATH']}", "APPLE_TEAM_ID": TEAM,
                    "VAYAD_API_BASE_URL": API, "VAYAD_AUTH_KEY": AUTH, "BUILD": BUILD, "RUNNER_TEMP": str(self.folder)}
        for bundle, identifier in ((self.app, APP), (self.widget, WIDGET)):
            bundle.mkdir(parents=True)
            info = {"CFBundleIdentifier": identifier, "CFBundleVersion": BUILD, "CFBundleShortVersionString": "0.1.0",
                    "CFBundleSupportedPlatforms": ["iPhoneOS"], "UIDeviceFamily": [1, 2]}
            if bundle == self.app:
                info.update(VayadAuthKey=AUTH, VayadAPIBaseURL=API)
                rights = ROOT / "apps/apple/SignIn-iOS.entitlements"
                (bundle / "PrivacyInfo.xcprivacy").write_bytes((ROOT / "apps/apple/Vayad/PrivacyInfo.xcprivacy").read_bytes())
            else:
                info["NSExtension"] = {"NSExtensionPointIdentifier": "com.apple.widgetkit-extension"}
                rights = ROOT / "apps/apple/VayadWidgets/VayadWidgets.entitlements"
            save(bundle / "Info.plist", info)
            signed = {**plistlib.loads(rights.read_bytes()), "application-identifier": f"PREFIX1234.{identifier}",
                      "com.apple.developer.team-identifier": TEAM, "get-task-allow": False, "beta-reports-active": True}
            save(self.signature(bundle), signed)
            profile = {"Name": f"Vayad GitHub {identifier}", "TeamIdentifier": [TEAM], "ApplicationIdentifierPrefix": ["PREFIX1234"],
                       "Platform": ["iOS"], "ExpirationDate": (datetime.now(UTC) + timedelta(days=10)).replace(tzinfo=None),
                       "Entitlements": signed}
            save(bundle / "embedded.mobileprovision", profile)
            save(self.profiles / f"{identifier}.mobileprovision", profile)
        self.tool("codesign", 'if [[ $1 == --verify ]]; then [[ ! -f "$RUNNER_TEMP/bad-seal" ]]; exit; fi\n'
                              'cat "$RUNNER_TEMP/$(basename "${!#}").plist"')
        self.tool("security", '[[ "$1 $2 $3" == "cms -D -i" ]] && cat "$4"')

    def tool(self, name, body):
        file = self.folder / name
        file.write_text("#!/bin/bash\nset -eu\n" + body + "\n")
        file.chmod(0o700)

    def signature(self, bundle):
        return self.folder / (bundle.name + ".plist")

    def check(self, *args):
        return subprocess.run([sys.executable, str(ROOT / "apps/apple/scripts/check_entitlements.py"), *args, str(self.app)],
                              capture_output=True, text=True, env=self.env, check=False)
