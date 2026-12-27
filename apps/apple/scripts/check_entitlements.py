"""Check Vayad's device archive, the profiles Apple issued, or the final signed store app."""
from __future__ import annotations

import argparse
import os
import plistlib
import re
import subprocess
import sys
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from xml.parsers.expat import ExpatError

APPLE = Path(__file__).resolve().parents[1]
BUNDLES = {"Vayad.app": "com.nasrinai.vayad", "VayadWidgets.appex": "com.nasrinai.vayad.widgets"}
NAMES = {"com.apple.developer.applesignin": "Sign in with Apple", "com.apple.security.application-groups": "App Groups"}
TEAM = "com.apple.developer.team-identifier"
IDENTIFIER = "application-identifier"
Plist = dict[str, Any]


def read(path: Path, *command: str) -> Plist:
    """Ask macOS to decode signatures and profiles. Never print their contents."""
    try:
        if command:
            raw = subprocess.run([*command, str(path)], capture_output=True, check=True).stdout
        else:
            raw = path.read_bytes()
        value = plistlib.loads(raw)
        if isinstance(value, dict):
            return value
    except (OSError, ValueError, plistlib.InvalidFileException, ExpatError, subprocess.CalledProcessError):
        pass
    raise SystemExit(f"Could not read {path.name}. Check the package and its signature.")


def bundles(app: Path, build: str | None = None) -> tuple[Path, Path]:
    """Validate the complete pair before requesting or replacing any signing material."""
    widget = app / "PlugIns/VayadWidgets.appex"
    if app.name != "Vayad.app" or not widget.is_dir() or list(app.glob("PlugIns/*.appex")) != [widget]:
        raise SystemExit("The release must contain Vayad.app with exactly one VayadWidgets.appex.")
    main = read(app / "Info.plist")
    version = main.get("CFBundleShortVersionString")
    number = build or main.get("CFBundleVersion")
    if not isinstance(version, str) or not re.fullmatch(r"\d+\.\d+\.\d+", version) or not number:
        raise SystemExit("The archive has no valid version or build number.")
    for bundle, info in ((app, main), (widget, read(widget / "Info.plist"))):
        if info.get("CFBundleIdentifier") != BUNDLES[bundle.name]:
            raise SystemExit(f"{bundle.name} has the wrong bundle ID.")
        if info.get("CFBundleVersion") != number or info.get("CFBundleShortVersionString") != version:
            raise SystemExit(f"{bundle.name} does not match version {version} build {number}.")
        if info.get("CFBundleSupportedPlatforms") != ["iPhoneOS"]:
            raise SystemExit(f"{bundle.name} must be built for iOS devices.")
        if bundle == widget:
            extension = info.get("NSExtension")
            if not isinstance(extension, dict) or extension.get("NSExtensionPointIdentifier") != "com.apple.widgetkit-extension":
                raise SystemExit("VayadWidgets.appex must be a WidgetKit extension.")
    if main.get("UIDeviceFamily") != [1, 2]:
        raise SystemExit("The release must support both iPhone and iPad.")
    if read(app / "PrivacyInfo.xcprivacy") != read(APPLE / "Vayad/PrivacyInfo.xcprivacy"):
        raise SystemExit("The packaged privacy manifest differs from the one in this release.")
    return app, widget


def check_rights(bundle: Path, rights: Plist, *, profile: bool) -> None:
    path = "SignIn-iOS.entitlements" if bundle.suffix == ".app" else "VayadWidgets/VayadWidgets.entitlements"
    for name, value in read(APPLE / path).items():
        given = rights.get(name)
        kept = all(item in given for item in value) if isinstance(value, list) and isinstance(given, list) else given == value
        if not kept:
            if profile:
                raise SystemExit(f"Enable {NAMES.get(name, name)} for {BUNDLES[bundle.name]} under Identifiers at "
                                 "developer.apple.com. Both App IDs need group.com.nasrinai.vayad.")
            raise SystemExit(f"{bundle.name} lost {name} when it was signed.")
    if rights.get("get-task-allow", False) is not False:
        raise SystemExit(f"{bundle.name} has debug permissions.")


def check_profile(bundle: Path, file: Path, team: str) -> str:
    """The historical App ID prefix can differ from the Team ID. Check both independently."""
    profile = read(file, "security", "cms", "-D", "-i")
    rights = profile.get("Entitlements")
    platforms = profile.get("Platform")
    if (not isinstance(rights, dict) or rights.get("beta-reports-active") is not True
            or "ProvisionedDevices" in profile or profile.get("ProvisionsAllDevices")
            or not isinstance(platforms, list) or "iOS" not in platforms):
        raise SystemExit(f"{bundle.name} needs an iOS App Store distribution profile.")
    expires = profile.get("ExpirationDate")
    if not isinstance(expires, datetime) or expires.replace(tzinfo=UTC) <= datetime.now(UTC):
        raise SystemExit(f"{bundle.name} needs a current distribution profile.")
    if profile.get("TeamIdentifier") != [team] or rights.get(TEAM) != team:
        raise SystemExit(f"{bundle.name} has a profile for another team.")
    prefixes = profile.get("ApplicationIdentifierPrefix")
    if not isinstance(prefixes, list) or len(prefixes) != 1 or not isinstance(prefixes[0], str) or not prefixes[0]:
        raise SystemExit(f"{bundle.name} has no unique App ID prefix.")
    expected = f"{prefixes[0]}.{BUNDLES[bundle.name]}"
    if rights.get(IDENTIFIER) != expected:
        raise SystemExit(f"{bundle.name} has a profile for another App ID.")
    check_rights(bundle, rights, profile=True)
    return expected


def main(arguments: list[str]) -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--store", action="store_true")
    mode.add_argument("--profiles", type=Path)
    parser.add_argument("--build")
    parser.add_argument("app", type=Path)
    args = parser.parse_args(arguments)
    team = os.environ.get("APPLE_TEAM_ID", "")
    if (args.store or args.profiles) and not re.fullmatch(r"[A-Z0-9]{10}", team):
        raise SystemExit("Set APPLE_TEAM_ID to the expected team before checking store profiles.")
    for bundle in bundles(args.app, args.build):
        if args.profiles:
            check_profile(bundle, args.profiles / f"{BUNDLES[bundle.name]}.mobileprovision", team)
            print(f"{bundle.name} has a current store profile with the required permissions.")
            continue
        if args.store and subprocess.run(["codesign", "--verify", "--strict", str(bundle)], capture_output=True, check=False).returncode:
            raise SystemExit(f"{bundle.name} failed code signature verification.")
        rights = read(bundle, "codesign", "--display", "--entitlements", "-", "--xml")
        check_rights(bundle, rights, profile=False)
        if args.store:
            expected = check_profile(bundle, bundle / "embedded.mobileprovision", team)
            if rights.get(TEAM) != team or rights.get(IDENTIFIER) != expected:
                raise SystemExit(f"{bundle.name} is signed for a different team or App ID.")
        print(f"{bundle.name} keeps its required permissions.")


if __name__ == "__main__":
    main(sys.argv[1:])
