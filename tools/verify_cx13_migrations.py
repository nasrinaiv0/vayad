"""Verify immutable CX13 migration identities and the pre-existing migration history.

The manifest is an evidence record, not permission to execute hosted SQL.
Future migrations may be added; existing paths and bytes may not be rewritten.
"""
import hashlib
import json
from pathlib import Path
import re


def git_blob(data: bytes) -> str:
    return hashlib.sha1(b"blob " + str(len(data)).encode("ascii") + b"\x00" + data).hexdigest()


def verify_inventory(root: Path) -> None:
    """Pin the entire ordered chain, including post-CX13 additions."""
    files = sorted((root / "supabase/migrations").glob("*.sql"))
    versions = set()
    lines = []
    for path in files:
        version = path.name.partition("_")[0]
        if not re.fullmatch(r"[0-9]{12,14}_[a-z0-9_]+\.sql", path.name) or version in versions:
            raise ValueError(f"Invalid or duplicate migration version: {path.name}")
        versions.add(version)
        lines.append(f"{hashlib.sha256(path.read_bytes()).hexdigest()}  {path.relative_to(root).as_posix()}")
    expected = (root / "supabase/operations/migrations.sha256").read_text().splitlines()
    if not lines or lines != expected:
        raise ValueError("Migration order or content changed. Review the SHA-256 inventory.")


def verify(root: Path) -> None:
    verify_inventory(root)
    manifest = json.loads((root / "supabase/operations/cx13-tracked-migrations.json").read_text())
    legacy = manifest["legacy_migrations"]
    promoted = manifest["files"]
    if len(legacy) != 25 or len(promoted) != 6:
        raise ValueError("Unexpected immutable migration inventory size")
    files = legacy + promoted
    paths = [item["path"] for item in files]
    if len(set(paths)) != len(paths):
        raise ValueError("Duplicate migration inventory entry")
    for item in files:
        path = item["path"]
        if not re.fullmatch(r"supabase/migrations/[0-9]{12,14}_[a-z0-9_]+\.sql", path):
            raise ValueError("Invalid immutable migration path")
        if git_blob((root / path).read_bytes()) != item["git_blob"]:
            raise ValueError("Immutable migration changed: " + path)
    tracked = sorted(str(p.relative_to(root)) for p in (root / "supabase/migrations").glob("*_cx13_*.sql"))
    if tracked != [item["path"] for item in promoted]:
        raise ValueError("Unexpected CX13 migration set or order")
    for item in promoted:
        if (root / item["original_path"]).exists():
            raise ValueError("Promoted proposal remains executable: " + item["original_path"])
    print(f"Verified {len(legacy)} historical and {len(promoted)} promoted migration blobs")


if __name__ == "__main__":
    verify(Path(__file__).resolve().parents[1])
