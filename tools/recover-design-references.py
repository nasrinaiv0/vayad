#!/usr/bin/env python3
"""Read-only recovery of exact Vayad reference bytes; no GitHub writes."""
from __future__ import annotations
import argparse
import base64
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import subprocess
import sys
import zipfile

REPO = "nasrinaiv0/vayad"
HERE = Path(__file__).resolve().parents[1]
ROOT = HERE / "docs" / "vayad" / "design-references"  # PNGs are git-ignored
MANIFEST = ROOT / "manifest.json"
APPROVED = "approved-layout-reference"


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def git_blob_sha(data: bytes) -> str:
    return hashlib.sha1(f"blob {len(data)}\0".encode("ascii") + data).hexdigest()


def match(data: bytes, entry: dict) -> bool:
    return (len(data) == entry["bytes"] and sha256(data) == entry["sha256"]
            and git_blob_sha(data) == entry["git_blob_sha"]
            and data.startswith(b"\x89PNG\r\n\x1a\n"))


def destination(entry: dict) -> Path:
    pos = PurePosixPath(entry["path"])
    if pos.is_absolute() or ".." in pos.parts or pos.suffix != ".png":
        raise ValueError("Unsafe manifest path")
    if not re.fullmatch(r"[0-9a-f]{40}", entry["git_blob_sha"]):
        raise ValueError("Invalid blob SHA")
    dest = ROOT.joinpath(*pos.parts)
    if not dest.resolve().is_relative_to(ROOT.resolve()):
        raise ValueError("Unsafe destination")
    return dest


def fetch(entry: dict) -> bytes:
    endpoint = f"repos/{REPO}/git/blobs/{entry['git_blob_sha']}"
    # GET only, use existing gh authentication, no token capture/printing.
    result = subprocess.run(["gh", "api", "--method", "GET", endpoint],
                            capture_output=True, check=True, timeout=45)
    obj = json.loads(result.stdout)
    if obj.get("sha") != entry["git_blob_sha"] or obj.get("encoding") != "base64":
        raise ValueError("Unexpected GitHub response")
    return base64.b64decode("".join(obj["content"].split()), validate=True)


def from_archive(archive: zipfile.ZipFile, entry: dict) -> bytes:
    # Match exact member or single containing-directory prefix, never extractall.
    name = entry["path"]
    members = [x for x in archive.infolist() if not x.is_dir() and
               (x.filename == name or x.filename.endswith("/" + name))]
    if len(members) != 1 or members[0].file_size != entry["bytes"]:
        raise ValueError("Missing, ambiguous or size-mismatched archive member")
    with archive.open(members[0]) as stream:
        return stream.read(entry["bytes"] + 1)


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--archive", type=Path, help="Exact original design ZIP (verified SHA-256)")
    p.add_argument("--recover-github", action="store_true", help="Opt-in GET-only recovery via authenticated gh")
    p.add_argument("--verify-only", action="store_true", help="Inspect local files, never recover/write")
    p.add_argument("--require-approved", action="store_true", help="Exit nonzero unless all 90 approved files verify")
    p.add_argument("--require-all", action="store_true", help="Exit nonzero unless all 94 files verify")
    a = p.parse_args()
    if a.verify_only and (a.archive or a.recover_github):
        p.error("--verify-only cannot be used with recovery options")
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    entries = manifest["images"]
    if (len(entries) != 94 or len({e["path"] for e in entries}) != 94 or
        sum(e["classification"] == APPROVED for e in entries) != 90):
        raise ValueError("Unexpected manifest inventory")
    archive = None
    if a.archive:
        with a.archive.open("rb") as source:
            digest = hashlib.file_digest(source, "sha256").hexdigest()
        if digest != manifest["source_archive_sha256"]:
            p.error("Original ZIP SHA-256 mismatch; refused to use archive")
        archive = zipfile.ZipFile(a.archive)
    good = approved = invalid = 0
    try:
        for entry in entries:
            path = destination(entry)
            label = entry["path"]
            if path.exists():
                if not path.is_file() or path.stat().st_size != entry["bytes"] or not match(path.read_bytes(), entry):
                    print(f"INVALID (preserved, not overwritten): {label}")
                    invalid += 1
                    continue
                print(f"VERIFIED local: {label}")
            else:
                if not archive and not a.recover_github:
                    print(f"MISSING: {label}")
                    continue
                data = None
                if archive:
                    try:
                        data = from_archive(archive, entry)
                        if not match(data, entry):
                            data = None
                            print(f"INVALID archive bytes: {label}")
                    except (KeyError, ValueError, OSError, zipfile.BadZipFile):
                        print(f"UNAVAILABLE in archive: {label}")
                if data is None and a.recover_github:
                    try:
                        data = fetch(entry)
                        if not match(data, entry):
                            data = None
                            print(f"INVALID GitHub bytes: {label}")
                    except (subprocess.SubprocessError, OSError, ValueError, KeyError):
                        # Never echo provider response, tokens, or subprocess stderr.
                        print(f"UNAVAILABLE from GitHub: {label} ({entry['git_blob_sha']})")
                if data is None:
                    continue
                path.parent.mkdir(parents=True, exist_ok=True)
                with path.open("xb") as output:
                    output.write(data)
                print(f"RECOVERED and VERIFIED: {label}")
            good += 1
            approved += entry["classification"] == APPROVED
    finally:
        if archive:
            archive.close()
    print(f"\nApproved references: {approved}/90; complete inventory: {good}/94; invalid local: {invalid}")
    if approved != 90:
        print("FRONTEND ALIGNMENT GATE BLOCKED: recover missing original approved references.")
    if invalid or (a.require_approved and approved != 90) or (a.require_all and good != 94):
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
