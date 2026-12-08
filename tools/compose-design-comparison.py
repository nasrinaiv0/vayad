"""Pair each original design reference with its runtime capture for visual review.

Run after ``node tools/capture-runtime-screens.mjs``. Reads the private originals recovered by
``tools/recover-design-references.py`` and writes git-ignored review images:

* ``artifacts/compare/pairs/<device>-<theme>-<nn-screen>.png``: original | runtime, labelled
* ``artifacts/compare/sheets/<device>-<theme>.png``: all 13 pairs for one device and theme

Originals stay local; never commit or publish the outputs (the repository is public).
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
REFS = ROOT / "docs/vayad/design-references/screens"
RUNTIME = ROOT / "artifacts/compare/runtime"
OUT = ROOT / "artifacts/compare"
FONT = Path("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf")
GAP, LABEL = 16, 36
INK, PAPER, MUTED = (17, 17, 17), (255, 255, 255), (110, 110, 110)


def font(size: int) -> ImageFont.ImageFont | ImageFont.FreeTypeFont:
    return ImageFont.truetype(str(FONT), size) if FONT.exists() else ImageFont.load_default()


def pair(original: Image.Image, runtime: Image.Image, title: str, commit: str) -> Image.Image:
    height = max(original.height, runtime.height)
    canvas = Image.new("RGB", (original.width + runtime.width + GAP, height + LABEL), PAPER)
    draw = ImageDraw.Draw(canvas)
    draw.text((8, 9), f"Original · {title}", fill=INK, font=font(16))
    draw.text((original.width + GAP + 8, 9), f"Runtime · {commit[:7]}", fill=INK, font=font(16))
    canvas.paste(original.convert("RGB"), (0, LABEL))
    canvas.paste(runtime.convert("RGB"), (original.width + GAP, LABEL))
    return canvas


def sheet(pairs: list[Image.Image], columns: int, scale: float, title: str) -> Image.Image:
    thumbs = [p.resize((round(p.width * scale), round(p.height * scale)), Image.Resampling.LANCZOS)
              for p in pairs]
    cell_w = max(t.width for t in thumbs) + GAP
    cell_h = max(t.height for t in thumbs) + GAP
    rows = -(-len(thumbs) // columns)
    canvas = Image.new("RGB", (cell_w * columns + GAP, cell_h * rows + GAP + 48), (236, 236, 236))
    ImageDraw.Draw(canvas).text((GAP, 14), title, fill=INK, font=font(22))
    for index, thumb in enumerate(thumbs):
        canvas.paste(thumb, (GAP + (index % columns) * cell_w, 48 + GAP + (index // columns) * cell_h))
    return canvas


def main() -> int:
    capture = json.loads((RUNTIME / "capture.json").read_text())
    commit: str = capture["commit"]
    (OUT / "pairs").mkdir(parents=True, exist_ok=True)
    (OUT / "sheets").mkdir(parents=True, exist_ok=True)
    layout = {"mobile": (5, 0.5), "tablet": (4, 0.4), "desktop": (3, 0.33)}
    missing: list[str] = []
    for device, (columns, scale) in layout.items():
        for theme in ("light", "dark"):
            made: list[Image.Image] = []
            for ref in sorted((REFS / device / theme).glob("*.png")):
                run = RUNTIME / device / theme / ref.name
                if not run.exists():
                    missing.append(f"{device}/{theme}/{ref.name}")
                    continue
                with Image.open(ref) as original, Image.open(run) as runtime:
                    combined = pair(original, runtime, f"{device} · {theme} · {ref.stem}", commit)
                combined.save(OUT / "pairs" / f"{device}-{theme}-{ref.stem}.png", optimize=True)
                made.append(combined)
            if made:
                sheet(made, columns, scale, f"Vayad {device} {theme}: original | runtime at {commit[:7]}") \
                    .save(OUT / "sheets" / f"{device}-{theme}.png", optimize=True)
    total = len(list((OUT / "pairs").glob("*.png")))
    print(f"{total} pairs written; missing runtime captures: {missing or 'none'}")
    return 1 if missing else 0


if __name__ == "__main__":
    sys.exit(main())
