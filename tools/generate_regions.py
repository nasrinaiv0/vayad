"""Build contracts/markets/regions.json: what a country suggests, from local copies of official data.

  python3 tools/generate_regions.py CLDR_CORE CLDR_DATES PHONE_METADATA

CLDR_CORE and CLDR_DATES are the unpacked npm packages cldr-core and cldr-dates-full. PHONE_METADATA is
metadata.min.json from libphonenumber-js. Nothing is downloaded, and no value is typed by hand.
"""
import argparse
import json
import re
from pathlib import Path
from typing import Any

MARKETS = Path(__file__).resolve().parents[1] / "contracts" / "markets"
#: A language counts for a country when it is official there or this share of the people use it, in percent.
SPOKEN = 8


def load(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def currencies(country: str, rows: list[dict[str, dict[str, str]]], known: set[str]) -> list[str]:
    """The legal tender of today. The country's own money, whose code starts with its letters, comes first."""
    now = [code for row in rows for code, use in row.items()
           if "_to" not in use and use.get("_tender") != "false" and code in known]
    return sorted(now, key=lambda code: not code.startswith(country))


def languages(territory: dict[str, Any]) -> list[str]:
    """Most used first. Codes are written the way browsers write them."""
    people = {code.replace("_", "-"): use for code, use in territory.get("languagePopulation", {}).items()}
    kept = [(float(use["_populationPercent"]), code) for code, use in people.items()
            if code != "und" and (use.get("_officialStatus") or float(use["_populationPercent"]) >= SPOKEN)]
    return [code for _, code in sorted(kept, key=lambda item: (-item[0], item[1]))]


def date_order(country: str, spoken: list[str], likely: dict[str, str], covered: dict[str, str], dates: Path) -> str:
    """dmy, mdy or ymd, as a short date is written there. A language with thin data only repeats a world default, so it is skipped."""
    own, script, _ = likely.get("und-" + country, "en-Latn-001").split("-")
    for language in [own, *(code.split("-")[0] for code in spoken), "en"]:
        if covered.get(language) != "modern":
            continue
        # CLDR's plain "en" is the English of the United States. Everywhere else falls back to world English.
        plain = "en-001" if language == "en" and country != "US" else language
        for locale in (f"{language}-{script}-{country}", f"{language}-{country}", f"{language}-{script}", plain):
            file = dates / "main" / locale / "ca-gregorian.json"
            if file.exists():
                gregorian = load(file)["main"][locale]["dates"]["calendars"]["gregorian"]
                pattern = gregorian["dateTimeFormats"]["availableFormats"]["yMd"]
                order = "".join(dict.fromkeys(re.sub("[^dmy]", "", re.sub("'[^']*'", "", pattern).lower())))
                if order not in {"dmy", "mdy", "ymd"}:
                    raise ValueError(f"{country}: unexpected date order {pattern}")
                return order
    raise ValueError(f"{country}: no date data")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("core", type=Path)
    parser.add_argument("dates", type=Path)
    parser.add_argument("phone", type=Path)
    args = parser.parse_args()
    catalog = load(MARKETS / "catalog.json")
    supplemental = args.core / "supplemental"
    tender = load(supplemental / "currencyData.json")["supplemental"]["currencyData"]["region"]
    people = load(supplemental / "territoryInfo.json")["supplemental"]["territoryInfo"]
    covered = load(args.core / "coverageLevels.json")["effectiveCoverageLevels"]
    likely = load(supplemental / "likelySubtags.json")["supplemental"]["likelySubtags"]
    calling = {country: code for code, countries in load(args.phone)["country_calling_codes"].items() for country in countries}
    # Entries without minor units, such as gold, can't be used for a draft.
    known = {item["code"] for item in catalog["currencies"] if item["minor_units"] is not None}
    regions = {}
    for country in (item["code"] for item in catalog["countries"]):
        spoken = languages(people.get(country, {}))
        regions[country] = {
            "currencies": currencies(country, tender.get(country, []), known),
            "dates": date_order(country, spoken, likely, covered, args.dates),
            "languages": spoken,
            "calling": calling.get(country),
        }
    rows = ",\n".join(f"  {json.dumps(code)}: {json.dumps(region)}" for code, region in regions.items())
    (MARKETS / "regions.json").write_text("{\n" + rows + "\n}\n", encoding="utf-8")


if __name__ == "__main__":
    main()
