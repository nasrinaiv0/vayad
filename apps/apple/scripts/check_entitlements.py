"""Check that a built iPhone app may still use Sign in with Apple and everything else it asks for.

    python3 apps/apple/scripts/check_entitlements.py [--store] path/to/Vayad.app
    python3 apps/apple/scripts/check_entitlements.py --profiles folder path/to/Vayad.app

An app can lose these when it is signed and still upload without an error. Then sign-in fails for everyone.
--store also requires a store profile, so a debug build can't be uploaded.
--profiles checks the profiles Apple made, before anything is signed.
"""
from __future__ import annotations

import plistlib
import subprocess
import sys
from pathlib import Path

APPLE = Path(__file__).resolve().parents[1]
NAMES = {"com.apple.developer.applesignin": "Sign in with Apple", "com.apple.security.application-groups": "App Groups"}


def wanted(bundle: Path) -> dict[str, object]:
    file = APPLE / ("SignIn-iOS.entitlements" if bundle.suffix == ".app" else f"{bundle.stem}/{bundle.stem}.entitlements")
    if not file.is_file():
        raise SystemExit(f"{bundle.name} has no entitlements file at {file.relative_to(APPLE)}.")
    found: dict[str, object] = plistlib.loads(file.read_bytes())
    return found


def signed(bundle: Path) -> dict[str, object]:
    done = subprocess.run(["codesign", "--display", "--entitlements", "-", "--xml", str(bundle)], capture_output=True, check=False)
    if done.returncode != 0 or not done.stdout.strip():
        return {}
    found: dict[str, object] = plistlib.loads(done.stdout)
    return found


def lost(bundle: Path, has: dict[str, object]) -> list[str]:
    """What the app asks for and wouldn't get."""
    missing = []
    for name, value in wanted(bundle).items():
        given = has.get(name)
        kept = set(value) <= set(given) if isinstance(value, list) and isinstance(given, list) else given == value
        if not kept:
            missing.append(name)
    return missing


def check_profile(bundle: Path, folder: Path) -> None:
    identifier = plistlib.loads((bundle / "Info.plist").read_bytes())["CFBundleIdentifier"]
    signed_file = (folder / f"{identifier}.mobileprovision").read_bytes()
    # The settings are readable text inside Apple's signed file.
    text = signed_file[signed_file.index(b"<?xml"):signed_file.index(b"</plist>") + len(b"</plist>")]
    if missing := lost(bundle, plistlib.loads(text)["Entitlements"]):
        turn_on = ", ".join(NAMES.get(name, name) for name in missing)
        raise SystemExit(f"Apple doesn't allow {identifier} to use this yet: {turn_on}. Turn it on for this App ID under "
                         "Identifiers at developer.apple.com, and choose the group group.com.nasrinai.vayad for App Groups.")
    print(f"{identifier}: Apple allows everything it asks for.")


def check(bundle: Path, store: bool) -> None:
    has = signed(bundle)
    if missing := lost(bundle, has):
        raise SystemExit(f"{bundle.name} lost {missing[0]} when it was signed.")
    if store and has.get("get-task-allow"):
        raise SystemExit(f"{bundle.name} is signed as a debug build.")
    if store and not (bundle / "embedded.mobileprovision").is_file():
        raise SystemExit(f"{bundle.name} has no store profile.")
    print(f"{bundle.name}: keeps everything it asks for.")


def main(arguments: list[str]) -> None:
    store = arguments[:1] == ["--store"]
    profiles = Path(arguments[1]) if arguments[:1] == ["--profiles"] and len(arguments) == 3 else None
    paths = arguments[2:] if profiles else arguments[1:] if store else arguments
    if len(paths) != 1 or not Path(paths[0]).is_dir():
        raise SystemExit(__doc__)
    app = Path(paths[0])
    for bundle in (app, *sorted(app.glob("PlugIns/*.appex"))):
        if profiles:
            check_profile(bundle, profiles)
        else:
            check(bundle, store)


if __name__ == "__main__":
    main(sys.argv[1:])
