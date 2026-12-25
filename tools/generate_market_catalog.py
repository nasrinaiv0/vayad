"""Build the Settings catalog from local ISO membership files, CLDR and the SIX list."""
import argparse
import json
from pathlib import Path
from xml.etree import ElementTree


#: Kosovo has no ISO 3166 code. XK is the user-assigned one that CLDR, the European Union and banks use.
ALSO = {"3166-1": [{"alpha_2": "XK", "name": "Kosovo"}], "639-2": []}


def code_names(iso_dir: Path, iso: str, names_file: Path, kind: str) -> list[dict[str, str]]:
    entries = json.loads((iso_dir / f"iso_{iso}.json").read_text(encoding="utf-8"))[iso] + ALSO[iso]
    cldr = json.loads(names_file.read_text(encoding="utf-8"))
    names = cldr["main"]["en"]["localeDisplayNames"][kind]
    # ISO 639-2 includes the two-letter Bihari macrolanguage code, which this CLDR
    # release does not localize. Use the standard's English name for that code.
    return sorted(
        ({"code": row["alpha_2"], "name": names.get(row["alpha_2"], row["name"])}
         for row in entries if "alpha_2" in row),
        key=lambda choice: choice["code"],
    )


def currency_catalog(six_file: Path) -> tuple[str, list[dict[str, str | int | None]]]:
    root = ElementTree.parse(six_file).getroot()
    currencies: dict[str, dict[str, str | int | None]] = {}
    for row in root.findall(".//CcyNtry"):
        code = row.findtext("Ccy")
        if code is None:
            continue
        name = row.findtext("CcyNm")
        precision = row.findtext("CcyMnrUnts")
        if not name or precision not in {"0", "1", "2", "3", "4", "N.A."}:
            raise ValueError(f"Missing market currency data for {code}")
        entry: dict[str, str | int | None] = {
            "code": code,
            "name": name.strip(),
            "minor_units": None if precision == "N.A." else int(precision),
        }
        previous = currencies.setdefault(code, entry)
        if previous != entry:
            raise ValueError(f"Inconsistent market currency data for {code}")
    return root.attrib["Pblshd"], [currencies[code] for code in sorted(currencies)]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("iso_dir", type=Path)
    parser.add_argument("cldr_en", type=Path)
    parser.add_argument("six_file", type=Path)
    parser.add_argument("--currency-migration", type=Path, default=Path(__file__).resolve().parents[1] /
                        "supabase/migrations/20261214043844_cx13_draft_market_currencies.sql",
                        help="Reviewed SQL defining currency precision; read only")
    args = parser.parse_args()
    currency_date, currencies = currency_catalog(args.six_file)
    catalog = {
        "currency_list_published": currency_date,
        "countries": code_names(args.iso_dir, "3166-1", args.cldr_en / "territories.json",
                                "territories"),
        "languages": code_names(args.iso_dir, "639-2", args.cldr_en / "languages.json", "languages"),
        "currencies": currencies,
    }
    target = Path(__file__).resolve().parents[1] / "contracts" / "markets" / "catalog.json"
    sql = args.currency_migration
    start = "    -- BEGIN GENERATED CURRENCIES\n"
    end = "    -- END GENERATED CURRENCIES\n"
    original = sql.read_text(encoding="utf-8")
    _, suffix = original.split(start, 1)
    previous_rows, _ = suffix.split(end, 1)
    rows = [f"      ('{item['code']}', {item['minor_units']})" for item in currencies
            if item["minor_units"] is not None]
    if previous_rows != ",\n".join(rows) + "\n":
        raise ValueError("Currency precision changed. Author and review a new forward migration; never edit historical SQL.")
    target.write_text(json.dumps(catalog, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
