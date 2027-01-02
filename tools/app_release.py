"""Check the store keys before a build starts, and tell Xcode how to export the app.

    python3 -m tools.app_release iphone-ready      can this key upload Vayad to TestFlight?
    python3 -m tools.app_release android-ready     does the upload key open?
    python3 -m tools.app_release apple-key         the App Store Connect key as a clean file
    python3 -m tools.app_release options export    export options for Xcode ("export" or "upload"),
                                                   with a folder of profiles for Vayad's own certificate

The keys arrive as environment variables from GitHub's encrypted secrets. Nothing here prints one.
Only the Python that comes with GitHub's runners is used. docs/vayad/app-builds.md explains the setup.
"""
from __future__ import annotations

import base64
import json
import os
import plistlib
import re
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from collections.abc import Mapping
from pathlib import Path
from typing import Any

BUNDLE = "com.nasrinai.vayad"
APPLE = ("APP_STORE_CONNECT_ISSUER_ID", "APP_STORE_CONNECT_KEY_ID", "APP_STORE_CONNECT_PRIVATE_KEY")
ANDROID = ("ANDROID_UPLOAD_KEY", "ANDROID_UPLOAD_KEY_PASSWORD")
ALIAS = "upload"
GUIDE = "See docs/vayad/app-builds.md."
API = "https://api.appstoreconnect.apple.com/v1/"
NUMBER = 32  # Bytes in each half of a P-256 signature.

Json = dict[str, Any]


class Unreachable(SystemExit):
    """A read may be retried. Never assume a failed write did not reach Apple."""


class Refused(SystemExit):
    """Apple said no. The status tells why: 403 for a missing right, 409 when there is no place left."""

    def __init__(self, text: str, status: int) -> None:
        super().__init__(text)
        self.status = status


def output(**values: str) -> None:
    with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as file:
        file.writelines(f"{name}={value}\n" for name, value in values.items())


def keys(names: tuple[str, ...]) -> dict[str, str] | None:
    """Only the optional Android build may skip a push before its keys are configured."""
    found = {name: os.environ.get(name, "").strip() for name in names}
    missing = [name for name, value in found.items() if not value]
    if not missing:
        return found
    text = f"Add {', '.join(missing)} to the app-stores environment in GitHub. {GUIDE}"
    if names != ANDROID or os.environ.get("GITHUB_EVENT_NAME") != "push":
        raise SystemExit(text)
    print(f"::notice title=No app was built::{text}")
    output(ready="false")
    return None


def private_key(pasted: str, name: str = APPLE[2]) -> str:
    """A key pasted on a phone can lose its line breaks. Put them back."""
    found = re.fullmatch(r"\s*-----BEGIN PRIVATE KEY-----([A-Za-z0-9+/=\s]+)-----END PRIVATE KEY-----\s*", pasted)
    if not found:
        raise SystemExit(f"{name} must hold the whole key file, with its BEGIN and END lines. {GUIDE}")
    body = "".join(found[1].split())
    lines = [body[start:start + 64] for start in range(0, len(body), 64)]
    return "\n".join(["-----BEGIN PRIVATE KEY-----", *lines, "-----END PRIVATE KEY-----", ""])


def token(apple: Mapping[str, str], now: int) -> str:
    """A 10-minute App Store Connect token."""
    def pack(data: bytes) -> str:
        return base64.urlsafe_b64encode(data).rstrip(b"=").decode()

    head = {"alg": "ES256", "kid": apple["APP_STORE_CONNECT_KEY_ID"], "typ": "JWT"}
    claims = {"iss": apple["APP_STORE_CONNECT_ISSUER_ID"], "iat": now, "exp": now + 600, "aud": "appstoreconnect-v1"}
    text = ".".join(pack(json.dumps(part).encode()) for part in (head, claims))
    with tempfile.NamedTemporaryFile() as unsigned:
        unsigned.write(text.encode())
        unsigned.flush()
        # The key goes in through a pipe, so it is never on disk here.
        done = subprocess.run(
            ["openssl", "dgst", "-sha256", "-sign", "/dev/stdin", unsigned.name],
            input=private_key(apple["APP_STORE_CONNECT_PRIVATE_KEY"]).encode(), capture_output=True, check=False,
        )
    if done.returncode != 0:
        raise SystemExit("APP_STORE_CONNECT_PRIVATE_KEY isn’t a readable key. Copy the whole .p8 file again.")
    # openssl writes 30 len 02 len <number> 02 len <number>. Apple wants the two numbers alone.
    der, start, numbers = done.stdout, 2, b""
    for _ in range(2):
        size = der[start + 1]
        numbers += der[start + 2:start + 2 + size].lstrip(b"\0").rjust(NUMBER, b"\0")
        start += 2 + size
    return f"{text}.{pack(numbers)}"


def details(error: urllib.error.HTTPError) -> str:
    """What Apple says is wrong, in its own words."""
    try:
        return " ".join(item["detail"] for item in json.load(error)["errors"])
    except (ValueError, KeyError, TypeError):
        return "Apple gave no reason."


def ask(path: str, bearer: str, body: Json | None = None, method: str = "GET") -> Json:
    request = urllib.request.Request(API + path, method=method, data=None if body is None else json.dumps(body).encode(),
                                     headers={"Authorization": f"Bearer {bearer}", "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(request, timeout=30) as reply:
            found: Json = json.loads(reply.read() or b"{}")
            return found
    except urllib.error.HTTPError as error:
        said = details(error)
        error.close()
        reason = {
            401: "Apple didn’t accept the key. Check the Issuer ID, the Key ID and the .p8 file.",
            403: "Apple refused the key. It needs the Admin role, and the account may have an agreement to accept.",
            409: f"Apple refused to make {path.split('/')[0]}: {said}",
        }.get(error.code, f"App Store Connect answered {error.code}. Try again later.")
        raise Refused(f"{reason} {GUIDE}", error.code) from None
    except OSError:
        raise Unreachable("App Store Connect couldn’t be reached. Try again later.") from None


def iphone_ready() -> None:
    apple = keys(APPLE)
    if apple is None:
        return
    bearer = token(apple, int(time.time()))
    # Apple's filters also match longer IDs that start the same, so compare the whole ID.
    apps = ask(f"apps?filter[bundleId]={BUNDLE}&fields[apps]=bundleId&limit=200", bearer)["data"]
    matches = [app["id"] for app in apps if app["attributes"]["bundleId"] == BUNDLE]
    if not matches:
        raise SystemExit(f"App Store Connect has no app for {BUNDLE} yet. Create it under Apps first. {GUIDE}")
    if len(matches) != 1 or not re.fullmatch(r"[1-9][0-9]*", matches[0]):
        raise SystemExit(f"Expected a single numeric App Store Connect ID for {BUNDLE}. {GUIDE}")
    ids = ask(f"bundleIds?filter[identifier]={BUNDLE}&limit=200", bearer)["data"]
    teams = [item["attributes"].get("seedId") or "" for item in ids if item["attributes"]["identifier"] == BUNDLE]
    if not teams or not re.fullmatch(r"[A-Z0-9]{10}", teams[0]):
        raise SystemExit(f"Apple gave no Team ID for {BUNDLE}. Register it under Identifiers first. {GUIDE}")
    output(ready="true", team=teams[0], app=matches[0])
    print("The key works and App Store Connect has the app.")


def android_ready() -> None:
    android = keys(ANDROID)
    if android is None:
        return
    with tempfile.TemporaryDirectory() as folder:
        store = Path(folder, "upload.p12")
        try:
            store.write_bytes(base64.b64decode("".join(android["ANDROID_UPLOAD_KEY"].split()), validate=True))
        except ValueError:
            raise SystemExit(f"ANDROID_UPLOAD_KEY isn’t complete. Copy all of ANDROID_UPLOAD_KEY.txt again. {GUIDE}") from None
        done = subprocess.run(
            ["keytool", "-list", "-keystore", str(store), "-storetype", "PKCS12", "-alias", ALIAS, "-storepass:env", ANDROID[1]],
            env={**os.environ, ANDROID[1]: android[ANDROID[1]]}, capture_output=True, check=False,
        )
    if done.returncode != 0:
        raise SystemExit(f"The Android upload key couldn’t be opened. Check that the key and its password belong together. {GUIDE}")
    output(ready="true")
    print("The upload key opens.")


def export_options(destination: str, team: str, profiles: Path | None = None) -> bytes:
    if destination not in ("export", "upload") or not re.fullmatch(r"[A-Z0-9]{10}", team):
        raise SystemExit("Choose export or upload, and set APPLE_TEAM_ID to the 10-character Team ID.")
    options: Json = {
        "method": "app-store-connect", "destination": destination, "teamID": team, "signingStyle": "automatic",
        "uploadSymbols": True, "manageAppVersionAndBuildNumber": False,
    }
    if profiles is not None:
        names = sorted(file.stem for file in profiles.glob("*.mobileprovision"))
        # The fingerprint names one certificate, of either kind.
        options |= {"signingStyle": "manual", "signingCertificate": (profiles / "certificate").read_text(encoding="utf-8"),
                    "provisioningProfiles": {name: f"Vayad GitHub {name}" for name in names}}
    return plistlib.dumps(options)


def main(arguments: list[str]) -> None:
    if arguments == ["iphone-ready"]:
        iphone_ready()
    elif arguments == ["android-ready"]:
        android_ready()
    elif arguments == ["apple-key"]:
        sys.stdout.write(private_key(os.environ.get("APP_STORE_CONNECT_PRIVATE_KEY", "")))
    elif len(arguments) in (2, 3) and arguments[0] == "options":
        profiles = Path(arguments[2]) if arguments[2:] else None
        sys.stdout.buffer.write(export_options(arguments[1], os.environ.get("APPLE_TEAM_ID", ""), profiles))
    else:
        raise SystemExit(__doc__)


if __name__ == "__main__":
    main(sys.argv[1:])
