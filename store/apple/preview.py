"""Draw the simulator's invoice with the same Standard PDF renderer as a free account."""
import json
import sys
from datetime import date
from pathlib import Path

from services.api.draft_snapshots import DraftContent
from services.api.templates import STANDARD_ID, entry_for, render_draft
from store.world import replies


def prepare(folder: Path, today: date) -> None:
    world = replies(today)
    invoice = json.dumps(world.pop("store-invoice"), ensure_ascii=False)
    content = DraftContent.model_validate_json(invoice)
    pdf = render_draft(content, None, entry_for(STANDARD_ID), "portrait", repeatable=True)
    (folder / "world.json").write_text(json.dumps(world, ensure_ascii=False), encoding="utf-8")
    (folder / "invoice.json").write_text(invoice, encoding="utf-8")
    (folder / "invoice.pdf").write_bytes(pdf)


if __name__ == "__main__":
    prepare(Path(sys.argv[1]), date.today())
