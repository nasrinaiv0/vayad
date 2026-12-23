"""Rebuild the fonts that draw premium designs in PDFs, from the same Fontsource releases the web app ships.

Usage: npm pack each package below, extract each into its own folder, then
  uv run --no-project --with fonttools --with brotli python tools/make_pdf_fonts.py <folder with the three packages>
The files are renamed because the Open Font License reserves the name "Playfair Display" for the original.
"""
from __future__ import annotations

import sys
from hashlib import sha256
from pathlib import Path

from fontTools.ttLib import TTFont

OUTPUT = Path(__file__).resolve().parents[1] / "contracts/templates/fonts"
FACES = {
    "VayadCapitals-SemiBold": "fontsource-cinzel-5.3.1/package/files/cinzel-latin-600-normal.woff2",
    "VayadDisplay-Bold": "fontsource-playfair-display-5.3.1/package/files/playfair-display-latin-700-normal.woff2",
    "VayadText-Regular": "fontsource-nunito-5.3.1/package/files/nunito-latin-400-normal.woff2",
    "VayadText-Bold": "fontsource-nunito-5.3.1/package/files/nunito-latin-700-normal.woff2",
}


def main(source: Path) -> None:
    for name, path in FACES.items():
        font = TTFont(source / path, recalcTimestamp=False)
        font.flavor = None
        family, style = name.split("-")
        for record in font["name"].names:
            text = {1: family, 2: style, 3: name, 4: f"{family} {style}", 6: name, 16: family, 17: style}.get(record.nameID)
            if text:
                record.string = text
        target = OUTPUT / f"{name}.ttf"
        font.save(target)
        print(f'"{name}": "{sha256(target.read_bytes()).hexdigest()}",  # {target.stat().st_size} bytes')


if __name__ == "__main__":
    main(Path(sys.argv[1]))
