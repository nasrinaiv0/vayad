"""Make the iPhone and iPad app's Nunito from the same Fontsource release the web app ships.

Usage: uv run --no-project --with fonttools --with brotli python tools/make_ios_fonts.py

The web app loads one variable file per alphabet. An app can't join those by itself, so each weight here is one
plain file with all of them. The weights are the ones in styles/tokens.css.
"""
from __future__ import annotations

import tempfile
from hashlib import sha256
from pathlib import Path

from fontTools.merge import Merger
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "node_modules/@fontsource-variable/nunito"
OUTPUT = ROOT / "apps/apple/Vayad/Resources/Fonts"
ALPHABETS = ("latin", "latin-ext", "vietnamese", "cyrillic", "cyrillic-ext")
# Body, label, action and heading, display and brand.
WEIGHTS = {"Regular": (445, 400), "Medium": (550, 500), "SemiBold": (625, 600), "Bold": (700, 700)}


def make(style: str, weight: int, named: int, folder: Path) -> TTFont:
    parts = []
    for alphabet in ALPHABETS:
        font = TTFont(SOURCE / f"files/nunito-{alphabet}-wght-normal.woff2", recalcTimestamp=False)
        font = instantiateVariableFont(font, {"wght": weight})
        font.flavor = None
        part = folder / f"{style}-{alphabet}.ttf"
        font.save(part)
        parts.append(str(part))
    font = Merger().merge(parts)
    font.recalcTimestamp = False
    font["head"].created = font["head"].modified = TTFont(parts[0])["head"].modified
    font["OS/2"].usWeightClass = named
    font["OS/2"].fsSelection = font["OS/2"].fsSelection & ~0x61 | (0x20 if style == "Bold" else 0x40)
    font["head"].macStyle = 1 if style == "Bold" else 0
    names = {1: "Nunito" if style in ("Regular", "Bold") else f"Nunito {style}", 2: style if style in ("Regular", "Bold") else "Regular",
             3: f"Vayad;Nunito-{style}", 4: f"Nunito {style}", 6: f"Nunito-{style}", 16: "Nunito", 17: style,
             13: "This Font Software is licensed under the SIL Open Font License, Version 1.1.", 14: "https://openfontlicense.org"}
    table = font["name"]
    table.names = [record for record in table.names if record.nameID == 0]
    for number, text in names.items():
        table.setName(text, number, 3, 1, 0x409)
        table.setName(text, number, 1, 0, 0)
    return font


def main() -> None:
    OUTPUT.mkdir(parents=True, exist_ok=True)
    (ROOT / "apps/apple/Licences/LICENSE-NUNITO.txt").write_bytes((SOURCE / "LICENSE").read_bytes())
    with tempfile.TemporaryDirectory() as folder:
        for style, (weight, named) in WEIGHTS.items():
            target = OUTPUT / f"Nunito-{style}.ttf"
            make(style, weight, named, Path(folder)).save(target)
            print(f"{target.name}: {target.stat().st_size} bytes, sha256 {sha256(target.read_bytes()).hexdigest()}")


if __name__ == "__main__":
    main()
