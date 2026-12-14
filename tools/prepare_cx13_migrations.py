"""Generate reviewed CX13 candidate files with a local Supabase CLI; never connect to a database."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
import time

NAMES = (
    "draft-market-currencies",
    "complete-draft-storage",
    "invoice-corrections",
    "collection-controls",
    "collection-enrollment",
    "group-collection-discovery",
)


def blob(data: bytes) -> str:
    return hashlib.sha1(b"blob " + str(len(data)).encode("ascii") + b"\x00" + data).hexdigest()


def generate(root: Path, cli: Path, output: Path) -> None:
    inventory = json.loads((root / "supabase/operations/forward-migration-inventory.json").read_text())
    proposals = [p for p in inventory["synthetic_proposal_order"] if p["scope"] == "CX13 dependency candidate"]
    if [p["path"] for p in proposals] != [f"supabase/proposals/{n}.sql" for n in NAMES]:
        raise RuntimeError("Unexpected reviewed migration order")
    sources = [(p, (root / p["path"]).read_bytes()) for p in proposals]
    if any(blob(data) != p["git_blob"] for p, data in sources):
        raise RuntimeError("Reviewed source blob mismatch")
    previous = max(p.name.split("_", 1)[0] for p in (root / "supabase/migrations").glob("*.sql"))
    output.mkdir(parents=True, exist_ok=False)
    migrations = output / "supabase/migrations"
    migrations.mkdir(parents=True)
    for name, (item, data) in zip(NAMES, sources, strict=True):
        existing = set(migrations.glob("*.sql"))
        subprocess.run(
            [str(cli), "migration", "new", "cx13_" + name.replace("-", "_")],
            cwd=output, input=data, check=True, timeout=30,
        )
        created = set(migrations.glob("*.sql")) - existing
        if len(created) != 1:
            raise RuntimeError("Expected one CLI-generated file")
        path = created.pop()
        if not re.fullmatch(r"[0-9]{14}_cx13_" + name.replace("-", "_") + r"\.sql", path.name):
            raise RuntimeError("Unexpected CLI filename")
        version = path.name.split("_", 1)[0]
        if version <= previous or path.read_bytes() != data:
            raise RuntimeError("Migration version or content mismatch")
        previous = version
        print(f"Generated {path.name} {item['git_blob']}", flush=True)
        time.sleep(1.1)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cli", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    generate(Path.cwd(), args.cli.resolve(strict=True), args.output.resolve())
