"""Public policies and help. Publishing them is not evidence of a legal review; see docs/vayad/legal-readiness.md."""
import json
from pathlib import Path
from typing import Literal, get_args

from fastapi import APIRouter
from pydantic import Field

from .domain import IsoDate, StrictModel
from .market_data import CATALOG

DocumentId = Literal["terms-of-service", "privacy-policy", "retention"]


class PolicySection(StrictModel):
    heading: str
    body: str


class PolicyDraft(StrictModel):
    title: str
    # Each document has its own version, which changes only with its text.
    version: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}(\.\d{1,3})?$")
    status: Literal["published"] = "published"
    sections: list[PolicySection]


class MarketReview(StrictModel):
    region: Literal["PH"] = "PH"
    name: Literal["Philippines"] = "Philippines"
    stage: Literal["under-review"] = "under-review"
    tax_issuance: Literal[False] = False
    payment_collection: Literal[False] = False


class LocaleChoice(StrictModel):
    code: str
    name: str


class CurrencyChoice(LocaleChoice):
    minor_units: Literal[0, 1, 2, 3, 4] | None
    draft_calculation: bool
    complete_draft_storage: bool


class SettingsCatalog(StrictModel):
    currency_list_published: IsoDate
    countries: list[LocaleChoice]
    languages: list[LocaleChoice]
    currencies: list[CurrencyChoice]
    ui_translation_languages: list[str]


def translated(folder: Path) -> list[str]:
    """English, and every language with a finished file. The web app offers exactly these."""
    return ["en", *sorted(path.stem for path in folder.glob("*.json") if path.stem != "index")]


CONTRACTS = Path(__file__).resolve().parents[2] / "contracts"
LOCALE_CATALOG = SettingsCatalog.model_validate({
    **CATALOG,
    "currencies": [
        {
            **item,
            "draft_calculation": item["minor_units"] is not None,
            "complete_draft_storage": item["minor_units"] is not None,
        }
        for item in CATALOG["currencies"]
    ],
    "ui_translation_languages": translated(CONTRACTS / "languages"),
})


# The same source builds the public no-script pages and powers the native policy reader.
_PUBLIC = json.loads((CONTRACTS / "policies/documents.json").read_text("utf-8"))
DOCUMENTS: dict[DocumentId, PolicyDraft] = {
    key: PolicyDraft.model_validate(_PUBLIC[key]) for key in get_args(DocumentId)
}

router = APIRouter(prefix="/api/v1/settings", tags=["settings"])


@router.get("/catalog", operation_id="getSettingsCatalog")
def settings_catalog() -> SettingsCatalog:
    """Provide standardized locale and currency choices independently of release eligibility."""
    return LOCALE_CATALOG


@router.get("/markets", operation_id="listSettingsMarkets")
def markets() -> list[MarketReview]:
    return [MarketReview()]


@router.get("/policies/{document}", operation_id="getSettingsPolicy")
def policy(document: DocumentId) -> PolicyDraft:
    return DOCUMENTS[document]
