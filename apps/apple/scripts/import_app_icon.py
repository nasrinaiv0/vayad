#!/usr/bin/env python3
"""Copy the original Vayad app icon into the Xcode asset catalog at build time.

Run after `python3 tools/prepare-branding.py`, which verifies the committed branding archives
against their recorded SHA-256 digests. This script never invents artwork: it extracts the
approved 1024 px icon from the verified kit and derives the macOS sizes with `sips` (macOS).
"""
import hashlib
import json
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
KIT = ROOT / "Vayad-App-Icon-Kit.zip"
MEMBER = "ios/Assets.xcassets/AppIcon.appiconset/AppIcon-1024.png"
ICONSET = Path(__file__).resolve().parents[1] / "Vayad/Resources/Assets.xcassets/AppIcon.appiconset"


def main() -> int:
    with zipfile.ZipFile(KIT) as kit:
        data = kit.read(MEMBER)
    if not data.startswith(b"\x89PNG\r\n\x1a\n"):
        print("App icon is not a PNG", file=sys.stderr)
        return 1
    (ICONSET / "AppIcon-1024.png").write_bytes(data)
    print("AppIcon-1024.png sha256", hashlib.sha256(data).hexdigest())
    images = [{"filename": "AppIcon-1024.png", "idiom": "universal", "platform": "ios", "size": "1024x1024"}]
    if shutil.which("sips"):
        for name, px, scale in (("AppIcon-mac-512.png", 512, "1x"), ("AppIcon-mac-512@2x.png", 1024, "2x")):
            subprocess.run(["sips", "-z", str(px), str(px), str(ICONSET / "AppIcon-1024.png"), "--out", str(ICONSET / name)],
                           check=True, capture_output=True)
            images.append({"filename": name, "idiom": "mac", "scale": scale, "size": "512x512"})
    (ICONSET / "Contents.json").write_text(json.dumps({"images": images, "info": {"author": "xcode", "version": 1}}, indent=2) + "\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
