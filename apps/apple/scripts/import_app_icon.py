#!/usr/bin/env python3
"""Stage the shared Vayad launcher exports in the generated Xcode catalog."""
import hashlib
import json
from pathlib import Path
from struct import unpack

ROOT = Path(__file__).resolve().parents[3]
LOGO = ROOT / "public/logo"
ICONSET = ROOT / "apps/apple/Vayad/Resources/Assets.xcassets/AppIcon.appiconset"


def icon(size: int) -> bytes:
    source = LOGO / f"vayad-icon-{size}.png"
    data = source.read_bytes()
    if (not data.startswith(b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR")
            or unpack(">II", data[16:24]) != (size, size)
            or (size == 1024 and data[24:26] != bytes((8, 2)))):
        raise ValueError(f"Invalid launcher export: {source.name}")
    return data


def main() -> None:
    # Use the same opaque white artwork for both appearances. The in-app
    # mark responds to dark mode independently of the home-screen icon.
    master = icon(1024)
    files = {"AppIcon-1024.png": master, "AppIcon-dark-1024.png": master}
    images = [
        {"filename": name, "idiom": "universal", "platform": "ios", "size": "1024x1024"}
        for name in files
    ]
    images[1]["appearances"] = [{"appearance": "luminosity", "value": "dark"}]
    for points in (16, 32, 128, 256, 512):
        for scale in (1, 2):
            name = f"AppIcon-mac-{points}@{scale}x.png"
            files[name] = icon(points * scale)
            images.append({"filename": name, "idiom": "mac", "scale": f"{scale}x",
                           "size": f"{points}x{points}"})
    for name, data in files.items():
        (ICONSET / name).write_bytes(data)
    catalog = {"images": images, "info": {"author": "xcode", "version": 1}}
    (ICONSET / "Contents.json").write_text(json.dumps(catalog, indent=2) + "\n")
    print("AppIcon-1024.png sha256", hashlib.sha256(master).hexdigest())


if __name__ == "__main__":
    main()
