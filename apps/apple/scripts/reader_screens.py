"""Extract only the two named public-reader captures from an xcresult export."""

import json
import re
import shutil
import sys
from pathlib import Path


def collect(folder: Path, device: str) -> None:
    if device not in ("iphone", "ipad"):
        raise ValueError("Invalid device family")
    tests = json.loads((folder / "manifest.json").read_text())
    found = set()
    for test in tests:
        if "testPublicDocumentsAndReturnToApp" not in test.get("testIdentifier", ""):
            continue
        for attachment in test["attachments"]:
            name = attachment.get("suggestedHumanReadableName", "")
            match = re.match(r"^vayad-(privacy|help)(?:[_. -]|$)", name)
            if not match:
                continue
            kind = match[1]
            source = folder / attachment["exportedFileName"]
            if (source.resolve().parent != folder.resolve() or source.is_symlink()
                    or source.suffix.lower() != ".png" or kind in found):
                raise ValueError("Unexpected public screenshot")
            with source.open("rb") as stream:
                if stream.read(8) != b"\x89PNG\r\n\x1a\n":
                    raise ValueError("Not a PNG screenshot")
            shutil.copyfile(source, folder.parent / f"{device}-{kind}.png")
            found.add(kind)
    if found != {"privacy", "help"}:
        raise ValueError("Missing named public-reader screenshots")


if __name__ == "__main__":
    collect(Path(sys.argv[1]), sys.argv[2])
