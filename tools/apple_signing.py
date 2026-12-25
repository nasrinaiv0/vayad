"""Sign the iPhone app with Vayad's own store certificate when Apple won't share the one it keeps.

    python3 -m tools.apple_signing certificate               find or make the certificate
    python3 -m tools.apple_signing prepare Vayad.app folder  also make the profiles and pack the key

This runs only when APPLE_CERTIFICATE_KEY is set, the private key the owner made once. Every build reuses
the certificate made with it. Apple can reject builds that wait for review once their certificate is
revoked, so nothing here ever revokes one. docs/vayad/app-builds.md explains the setup.
"""
from __future__ import annotations

import base64
import os
import plistlib
import secrets
import subprocess
import sys
import tempfile
import time
from datetime import UTC, datetime
from pathlib import Path

from tools import app_release
from tools.app_release import GUIDE, Json

SECRET = "APPLE_CERTIFICATE_KEY"
PROFILE = "Vayad GitHub "
# macOS can't open the newer kind of file that openssl writes by itself.
PACKING = ("-certpbe", "PBE-SHA1-3DES", "-keypbe", "PBE-SHA1-3DES", "-macalg", "sha1")


def openssl(*arguments: str, given: bytes = b"") -> bytes:
    done = subprocess.run(["openssl", *arguments], input=given, capture_output=True, check=False)
    if done.returncode != 0:
        raise SystemExit(f"openssl {arguments[0]} failed. Check that {SECRET} holds the whole key. {GUIDE}")
    return done.stdout


def signing_key() -> bytes:
    key = app_release.private_key(os.environ[SECRET], SECRET).encode()
    if b"BEGIN PUBLIC KEY" not in openssl("rsa", "-pubout", given=key):
        raise SystemExit(f"{SECRET} must be an RSA key. {GUIDE}")
    return key


def request(key: bytes) -> str:
    """Ask for a certificate for this key. Apple replaces the name with the team's."""
    with tempfile.TemporaryDirectory() as folder:
        settings = Path(folder, "request.cnf")
        settings.write_text("[req]\ndistinguished_name = name\nprompt = no\n[name]\nCN = Vayad\n", encoding="utf-8")
        return openssl("req", "-new", "-sha256", "-key", "/dev/stdin", "-config", str(settings), given=key).decode()


def content(certificate: Json) -> bytes:
    return openssl("x509", "-inform", "DER", given=base64.b64decode(certificate["attributes"]["certificateContent"]))


def certificate(key: bytes, bearer: str) -> Json:
    """The team's valid certificate for this key, or a new one."""
    public = openssl("pkey", "-pubout", given=key)
    for found in app_release.ask("certificates?filter[certificateType]=DISTRIBUTION&limit=200", bearer)["data"]:
        valid = datetime.fromisoformat(found["attributes"]["expirationDate"]) > datetime.now(UTC)
        if valid and openssl("x509", "-noout", "-pubkey", given=content(found)) == public:
            print("Vayad's store certificate is ready.")
            reused: Json = found
            return reused
    made: Json = app_release.ask("certificates", bearer, method="POST", body={"data": {
        "type": "certificates", "attributes": {"certificateType": "DISTRIBUTION", "csrContent": request(key)}}})["data"]
    print("Apple made a store certificate for Vayad.")
    return made


def identifiers(app: Path) -> list[str]:
    bundles = (app, *sorted(app.glob("PlugIns/*.appex")))
    return [plistlib.loads((bundle / "Info.plist").read_bytes())["CFBundleIdentifier"] for bundle in bundles]


def app_ids(names: list[str], bearer: str) -> dict[str, str]:
    known = app_release.ask(f"bundleIds?filter[identifier]={','.join(names)}&limit=200", bearer)["data"]
    found = {item["attributes"]["identifier"]: item["id"] for item in known}
    if missing := [name for name in names if name not in found]:
        raise SystemExit(f"Add {', '.join(missing)} under Identifiers at developer.apple.com first. {GUIDE}")
    return {name: found[name] for name in names}


def profile(name: str, app_id: str, signer: str, bearer: str) -> bytes:
    """A fresh store profile, so it always matches what the App ID allows today."""
    title = PROFILE + name
    for old in app_release.ask("profiles?filter[profileType]=IOS_APP_STORE&limit=200", bearer)["data"]:
        if old["attributes"]["name"] == title:
            app_release.ask(f"profiles/{old['id']}", bearer, method="DELETE")
    made = app_release.ask("profiles", bearer, method="POST", body={"data": {
        "type": "profiles", "attributes": {"name": title, "profileType": "IOS_APP_STORE"},
        "relationships": {"bundleId": {"data": {"type": "bundleIds", "id": app_id}},
                          "certificates": {"data": [{"type": "certificates", "id": signer}]}}}})
    return base64.b64decode(made["data"]["attributes"]["profileContent"])


def pack(key: bytes, signer: bytes, folder: Path) -> None:
    """Put the key and its certificate in one file for the Mac's keychain."""
    password = folder / "password"
    password.write_text(secrets.token_hex(24), encoding="utf-8")
    openssl("pkcs12", "-export", "-out", str(folder / "distribution.p12"), "-passout", f"file:{password}",
            "-name", "Vayad store certificate", *PACKING, given=key + signer)


def main(arguments: list[str]) -> None:
    if arguments[:1] not in (["certificate"], ["prepare"]) or len(arguments) != (1 if arguments[0] == "certificate" else 3):
        raise SystemExit(__doc__)
    if not os.environ.get(SECRET, "").strip():
        print("Apple keeps the store certificate.")
        return
    os.umask(0o077)
    key = signing_key()
    apple = {name: os.environ[name].strip() for name in app_release.APPLE}
    bearer = app_release.token(apple, int(time.time()))
    if arguments == ["certificate"]:
        certificate(key, bearer)
        return
    app, folder = Path(arguments[1]), Path(arguments[2])
    ids = app_ids(identifiers(app), bearer)
    signer = certificate(key, bearer)
    for name, app_id in ids.items():
        (folder / f"{name}.mobileprovision").write_bytes(profile(name, app_id, signer["id"], bearer))
    pack(key, content(signer), folder)


if __name__ == "__main__":
    main(sys.argv[1:])
