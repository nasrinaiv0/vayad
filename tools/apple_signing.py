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
import re
import secrets
import subprocess
import sys
import tempfile
import time
from datetime import UTC, datetime
from pathlib import Path

from apps.apple.scripts.check_entitlements import BUNDLES, bundles
from tools import app_release
from tools.app_release import GUIDE, Json

SECRET = "APPLE_CERTIFICATE_KEY"
PROFILE = "Vayad GitHub "
# Apple lists these as separate kinds, and both sign an iPhone app for the store. The newer kind comes first.
KINDS = {"DISTRIBUTION": "Apple Distribution", "IOS_DISTRIBUTION": "iOS Distribution"}
FULL = 409
# macOS can't open the newer kind of file that openssl writes by itself.
PACKING = ("-certpbe", "PBE-SHA1-3DES", "-keypbe", "PBE-SHA1-3DES", "-macalg", "sha1")


def openssl(*arguments: str, given: bytes = b"") -> bytes:
    done = subprocess.run(["openssl", *arguments], input=given, capture_output=True, check=False)
    if done.returncode != 0:
        raise SystemExit(f"openssl {arguments[0]} failed. Check that {SECRET} holds the whole key. {GUIDE}")
    return done.stdout


def signing_key() -> bytes:
    pasted = os.environ[SECRET].strip()
    # Existing distribution keys can be traditional PKCS#1. Accept only the unencrypted
    # envelope here and let OpenSSL read and convert it. Connect API keys stay separate.
    legacy = re.fullmatch(r"-----BEGIN RSA PRIVATE KEY-----([A-Za-z0-9+/=\s]+)-----END RSA PRIVATE KEY-----", pasted)
    if legacy:
        try:
            der = base64.b64decode("".join(legacy[1].split()), validate=True)
        except ValueError:
            raise SystemExit(f"Check that {SECRET} holds the whole RSA key. {GUIDE}") from None
        key = openssl("pkcs8", "-topk8", "-nocrypt", "-inform", "DER", "-passin", "pass:", given=der)
    else:
        key = app_release.private_key(pasted, SECRET).encode()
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


def valid_certificates(bearer: str) -> list[Json]:
    found = app_release.ask(f"certificates?filter[certificateType]={','.join(KINDS)}&limit=200", bearer)["data"]
    return [item for item in found if datetime.fromisoformat(item["attributes"]["expirationDate"]) > datetime.now(UTC)]


def summary(certificates: list[Json]) -> str:
    """How many the team has of each kind, and until when. The log is public, so nothing else is said."""
    lines = []
    for kind, name in KINDS.items():
        ends = sorted(item["attributes"]["expirationDate"][:10] for item in certificates if item["attributes"]["certificateType"] == kind)
        lines.append(f"{name}: {len(ends)}, until {', '.join(ends)}" if ends else f"{name}: none")
    return "; ".join(lines)


def certificate(key: bytes, bearer: str) -> Json:
    """The team's valid certificate for this key, or a new one of the first kind that still has a place."""
    public, existing = openssl("pkey", "-pubout", given=key), valid_certificates(bearer)
    for found in existing:
        if openssl("x509", "-noout", "-pubkey", given=content(found)) == public:
            print("Vayad's store certificate is ready.")
            return found
    for kind, name in KINDS.items():
        try:
            made: Json = app_release.ask("certificates", bearer, method="POST", body={"data": {
                "type": "certificates", "attributes": {"certificateType": kind, "csrContent": request(key)}}})["data"]
        except app_release.Refused as refused:
            # App Store Connect also uses 409 for a malformed request. Only retry a capacity error.
            if refused.status != FULL or "already have a current" not in str(refused).lower():
                raise
            print(f"Apple has no place for another {name} certificate.")
            continue
        print(f"Apple made an {name} certificate for Vayad.")
        return made
    raise SystemExit(f"The Apple team has no place for Vayad's certificate. It has {summary(existing)}. {GUIDE}")


def report(bearer: str) -> None:
    """What decides whether Apple signs with the certificate it keeps. Said before anything waits for a Mac."""
    try:
        # Only an Admin key may see the team's users. Nothing about them is kept or printed.
        app_release.ask("users?limit=1&fields[users]=roles", bearer)
        print("Admin access: yes")
    except app_release.Refused as refused:
        if refused.status != 403:
            raise
        print(f"::warning title=The saved App Store Connect key has no Admin access::Apple may refuse to sign. {GUIDE}")
    print(f"Certificates on the Apple team: {summary(valid_certificates(bearer))}")


def app_ids(bearer: str) -> dict[str, str]:
    names = BUNDLES.values()
    known = app_release.ask(f"bundleIds?filter[identifier]={','.join(names)}&limit=200", bearer)["data"]
    found = {item["attributes"]["identifier"]: item["id"] for item in known}
    if missing := [name for name in names if name not in found]:
        raise SystemExit(f"Add {', '.join(missing)} under Identifiers at developer.apple.com first. {GUIDE}")
    return {name: found[name] for name in names}


def profile(name: str, app_id: str, signer: str, bearer: str) -> bytes:
    """A fresh store profile, so it always matches what the App ID allows today."""
    title = PROFILE + name
    for old in app_release.ask(f"bundleIds/{app_id}/profiles?fields[profiles]=name,profileType&limit=200", bearer)["data"]:
        if old["attributes"]["name"] == title and old["attributes"]["profileType"] == "IOS_APP_STORE":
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
    apple = {name: os.environ[name].strip() for name in app_release.APPLE}
    if not os.environ.get(SECRET, "").strip():
        print("Apple keeps the store certificate.")
        report(app_release.token(apple, int(time.time())))
        return
    os.umask(0o077)
    key = signing_key()
    bearer = app_release.token(apple, int(time.time()))
    if arguments == ["certificate"]:
        app_ids(bearer)
        certificate(key, bearer)
        return
    app, folder = Path(arguments[1]), Path(arguments[2])
    bundles(app, os.environ.get("BUILD"))
    ids = app_ids(bearer)
    signer = certificate(key, bearer)
    for name, app_id in ids.items():
        (folder / f"{name}.mobileprovision").write_bytes(profile(name, app_id, signer["id"], bearer))
    signed = content(signer)
    fingerprint = openssl("x509", "-noout", "-fingerprint", "-sha1", given=signed).decode().partition("=")[2]
    (folder / "certificate").write_text(fingerprint.strip().replace(":", ""), encoding="utf-8")
    pack(key, signed, folder)


if __name__ == "__main__":
    main(sys.argv[1:])
