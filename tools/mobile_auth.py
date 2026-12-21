"""Verify public mobile sign-in configuration without a network request or signing."""
from __future__ import annotations

import argparse
import json
import os
import plistlib
import re
import zipfile
from pathlib import Path


def check_apple(package: Path, key: str) -> None:
    with zipfile.ZipFile(package) as archive:
        info = [entry for entry in archive.infolist() if re.fullmatch(r"Payload/[^/]+\.app/Info\.plist", entry.filename)]
        if len(info) != 1 or info[0].file_size > 1024 * 1024:
            raise ValueError
        app = plistlib.loads(archive.read(info[0]))
        if not isinstance(app, dict) or app.get("CFBundleIdentifier") != "com.nasrinai.vayad" or (
            app.get("VayadAuthKey") != key or app.get("VayadAPIBaseURL") != os.environ.get("VAYAD_API_BASE_URL")
        ):
            raise ValueError


def check_android(package: Path, key: str) -> None:
    prefix = {".aab": "base/assets/public/", ".apk": "assets/public/"}[package.suffix]
    with zipfile.ZipFile(package) as archive:
        page = archive.getinfo(prefix + "index.html")
        if page.file_size > 1024 * 1024 or b"viewport-fit=contain" not in archive.read(page):
            raise ValueError
        config = [entry for entry in archive.infolist() if entry.filename == prefix + "vayad-auth.json"]
        if len(config) != 1 or config[0].file_size > 1024:
            raise ValueError
        if json.loads(archive.read(config[0])) != {"publishable": key}:
            raise ValueError
        # The marker is emitted only for Vayad's project. Also check that the
        # packaged Vite client itself includes that same publishable value.
        # Rolldown may use single, double or template-string quotes.
        literal = re.compile(rb"([\'\"`])" + re.escape(key.encode("ascii")) + rb"\1")
        if not any(literal.search(archive.read(entry)) for entry in archive.infolist()
                   if entry.filename.startswith(prefix + "assets/") and entry.filename.endswith(".js")
                   and entry.file_size < 16 * 1024 * 1024):
            raise ValueError


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("platform", choices=["apple", "android"])
    parser.add_argument("package", type=Path, nargs="?")
    args = parser.parse_args()
    key = os.environ.get("VAYAD_AUTH_KEY", "")
    if not re.fullmatch(r"sb_publishable_[A-Za-z0-9_-]+", key):
        raise SystemExit("Use the public Supabase publishable key for Vayad.")
    if args.platform == "apple" and os.environ.get("VAYAD_API_BASE_URL") != "https://vayad.nasrinai.com":
        raise SystemExit("Apple account builds require the Vayad production API origin.")
    if args.package is not None:
        try:
            (check_apple if args.platform == "apple" else check_android)(args.package, key)
        except (KeyError, OSError, ValueError, plistlib.InvalidFileException, zipfile.BadZipFile):
            raise SystemExit("The mobile package does not match the expected Vayad public configuration.") from None


if __name__ == "__main__":
    main()
