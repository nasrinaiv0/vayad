"""Shared ISO/CLDR codes and precision. Locale data grants no market eligibility."""
import json
from pathlib import Path
from typing import TypedDict, cast


class Choice(TypedDict):
    code: str
    name: str


class CurrencyChoice(Choice):
    minor_units: int | None


class MarketCatalog(TypedDict):
    currency_list_published: str
    countries: list[Choice]
    languages: list[Choice]
    currencies: list[CurrencyChoice]


CATALOG_PATH = Path(__file__).resolve().parents[2] / "contracts" / "markets" / "catalog.json"
CATALOG = cast(MarketCatalog, json.loads(CATALOG_PATH.read_text(encoding="utf-8")))
MINOR_UNITS = {
    item["code"]: item["minor_units"] for item in CATALOG["currencies"]
    if item["minor_units"] is not None
}
