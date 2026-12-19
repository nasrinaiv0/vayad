"""Verify byte-exact original Vayad packages and materialize approved web assets.

The root files were uploaded through GitHub's iPhone browser UI. The mascot
archive is split for the browser upload limit. Join only the two pinned parts,
in order, after individually verifying size and SHA-256. Never publish ZIPs,
source scripts, proof screenshots or native resource trees to the web root.
"""
import hashlib
import io
import stat
from struct import pack
from pathlib import Path, PurePosixPath
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
ICON = "Vayad-App-Icon-Kit.zip"
MASCOT = "Vayad-Aries-Production-Mascot-Kit.zip"
PACKAGES = {
    ICON: ("4e261c06d6ccb0db6669b259277c1ac49fe74dcc513ee17b37cd3ac72624be09", 39, "icons"),
    MASCOT: ("f66b8951afeca156be758916433ed3b35b7f11a85fdddc91fb5fddb45ebcb801", 83, "aries"),
}
PARTS = (
    (MASCOT + ".part01", 16777216, "5c3be369549be0533a202cd26d49634bb583a2687d46a3d10dbd072b6db4643a"),
    (MASCOT + ".part02", 15037352, "4ce755d7cf168409801341b160b30aa180e77b2b6a7b20007f364fdfdc375100"),
)
EXPECTED = {"icons": 1, "favicon": 1, "expressions": 16, "rig": 23, "hero": 4, "manifest": 1}

def read_exact(root, name, size, digest):
    path = root / name
    if path.is_symlink() or not path.is_file():
        raise ValueError(f"Missing or unsafe original file: {name}")
    if path.stat().st_size != size:
        raise ValueError(f"Original size mismatch: {name}")
    data = path.read_bytes()
    if len(data) != size or hashlib.sha256(data).hexdigest() != digest:
        raise ValueError(f"Original hash mismatch: {name}")
    return data

def original_archives(root=ROOT):
    logo = read_exact(root, ICON, 1654190, PACKAGES[ICON][0])
    mascot = b"".join(read_exact(root, *part) for part in PARTS)
    if hashlib.sha256(mascot).hexdigest() != PACKAGES[MASCOT][0]:
        raise ValueError("Reconstructed mascot SHA-256 mismatch")
    return {ICON: logo, MASCOT: mascot}

def read_packages(root=ROOT):
    result = []
    for name, data in original_archives(root).items():
        _, count, kind = PACKAGES[name]
        with ZipFile(io.BytesIO(data)) as z:
            entries = z.infolist()
            seen = set()
            if len(entries) != count or sum(i.file_size for i in entries) > 100_000_000:
                raise ValueError(f"Archive count or expanded-size mismatch: {name}")
            for i in entries:
                p = PurePosixPath(i.filename)
                if (p.is_absolute() or ".." in p.parts or "\\" in i.filename
                    or ":" in i.filename or str(p) != i.filename
                    or i.filename in seen or i.is_dir()
                    or stat.S_ISLNK(i.external_attr >> 16)):
                    raise ValueError(f"Unsafe archive entry: {i.filename}")
                seen.add(i.filename)
                result.append((kind, i.filename, z.read(i)))
    return result

STORE_ICONS = {
    "ios/Assets.xcassets/AppIcon.appiconset/AppIcon-1024.png": 1024,
    "stores/google-play-512.png": 512,
}


def runtime_assets(entries):
    # Verify pinned originals before either native build consumes them. Never upscale.
    icons = {name: data for kind, name, data in entries if kind == "icons"}
    for name, size in STORE_ICONS.items():
        expected = b"\x89PNG\r\n\x1a\n" + pack(">I4sII", 13, b"IHDR", size, size)
        if not icons.get(name, b"").startswith(expected):
            raise ValueError(f"Store icon must be an original {size}px square PNG: {name}")
    selected = {}
    counts = dict.fromkeys(EXPECTED, 0)
    for kind, name, data in entries:
        if kind == "icons" and name == "stores/google-play-512.png":
            path, key = "branding/original/" + name, "icons"
        elif kind == "icons" and name == "android/res/mipmap-mdpi/ic_launcher.png":
            path, key = "favicon.ico", "favicon"
            # An ICO directory with one 48 px image embeds the approved PNG unchanged.
            data = pack("<HHHBBBBHHII", 0, 1, 1, 48, 48, 0, 0, 1, 32, len(data), 22) + data
        elif kind == "aries" and name.startswith("assets/expressions/") and name.endswith(".webp"):
            path, key = "mascots/aries/" + name, "expressions"
        elif kind == "aries" and name.startswith("assets/rig/") and name.endswith(".webp"):
            path, key = "mascots/aries/" + name, "rig"
        elif kind == "aries" and name.startswith("motion/") and name.endswith(".mp4"):
            path, key = "mascots/aries/" + name, "hero"
        elif kind == "aries" and name == "assets/manifest.json":
            path, key = "mascots/aries/" + name, "manifest"
        else:
            continue
        if path in selected:
            raise ValueError(f"Duplicate runtime path: {path}")
        selected[path] = data
        counts[key] += 1
    if counts != EXPECTED:
        raise ValueError(f"Runtime asset counts differ: {counts}")
    return selected

def build(root=ROOT):
    entries = read_packages(root)
    selected = runtime_assets(entries)
    public = root / "public"
    # Validate every destination before performing any writes.
    if public.is_symlink():
        raise ValueError("Symlinked public directory")
    for name in selected:
        dest = public / name
        if dest.is_symlink() or any(p.is_symlink() for p in dest.parents if p != root.parent):
            raise ValueError(f"Unsafe runtime destination: {name}")
    for name, data in selected.items():
        dest = public / name
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(data)
    print(f"Verified {len(entries)} original files; materialized {len(selected)} runtime assets")
    print("Icon and reconstructed mascot SHA-256: exact matches")

if __name__ == "__main__":
    build()
