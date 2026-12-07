"""Public draft content. Review status is deliberately independent of currency and locale."""
from typing import Literal

from fastapi import APIRouter

from .domain import IsoDate, StrictModel
from .market_data import CATALOG

DocumentId = Literal["terms-of-service", "privacy-policy", "retention"]


class PolicySection(StrictModel):
    heading: str
    body: str


class PolicyDraft(StrictModel):
    title: str
    version: Literal["2026-12-07-review.4"] = "2026-12-07-review.4"
    status: Literal["review-draft"] = "review-draft"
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
    ui_translation_languages: list[Literal["en"]]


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
    "ui_translation_languages": ["en"],
})


DOCUMENTS: dict[DocumentId, PolicyDraft] = {
    "terms-of-service": PolicyDraft(title="Terms of Service", sections=[
        PolicySection(heading="Using your workspace", body=(
            "Vayad helps you prepare invoice drafts, calculate estimates and organize customer "
            "records. Use only accounts and workspaces you are authorized to access. Keep your "
            "sign-in credentials secure and notify support if you suspect unauthorized access.")),
        PolicySection(heading="Drafts and calculations", body=(
            "Review the customer, currency, amounts, rates and due date before sharing a draft. "
            "Drafts and sample PDFs are for review. They are not tax invoices, receipts or "
            "confirmation that a payment was collected. Country and currency preferences do "
            "not establish eligibility for tax invoicing or payment processing.")),
        PolicySection(heading="Customer information", body=(
            "Enter only information you are authorized to use and need for invoicing. Workspace "
            "permissions govern who can see shared records. Check the destination before "
            "sharing or downloading any document with customer or business details.")),
        PolicySection(heading="Recurring drafts and connections", body=(
            "When available, a schedule prepares a copy for your review. Pausing or cancelling "
            "a schedule stops future copies. Existing drafts and run history remain available. "
            "Creating a draft does not send it, issue it, or collect payment. Any connected "
            "service requires its own authorization and may have separate terms.")),
        PolicySection(heading="Before these terms take effect", body=(
            "This review draft awaits approval of the contracting entity, service contact, "
            "commercial terms, termination and dispute process. Any final terms must preserve "
            "applicable consumer rights.")),
    ]),
    "privacy-policy": PolicyDraft(title="Privacy Policy", sections=[
        PolicySection(heading="Account and workspace information", body=(
            "Vayad uses account, session and workspace information to sign you in and enforce "
            "access permissions, including two-factor authentication where applicable. On "
            "supported Apple devices, App Lock uses system authentication. Vayad does not "
            "receive the biometric information used to unlock the device.")),
        PolicySection(heading="Drafts, client records and profiles", body=(
            "Drafts can include customer names, notes, line items, prices, discounts and tax "
            "inputs. The calculation service processes the inputs you submit. Your browser "
            "stores device preferences and the open draft. Signed-in accounts can store "
            "private client records and basic saved drafts. When complete cloud drafts are "
            "available, they may also store party details, dates, descriptions, branding and "
            "other saved invoice fields. Profiles may contain business contacts, a logo, a "
            "tax identifier and optional payment instructions or bank details.")),
        PolicySection(heading="Optional design generation", body=(
            "When the optional design generator is available and you request a design, Vayad "
            "sends the use type, business category, style and selected brand colors under its "
            "approved provider routing. It does not send uploaded logos, customer records, "
            "invoice contents, bank details or sign-in credentials. Built-in designs are also "
            "available.")),
        PolicySection(heading="Download and privacy requests", body=(
            "Where available, a personal records download includes saved personal drafts, "
            "client contacts, recurring rules and history, submitted privacy requests and "
            "the saved profile. The direct download has size limits. Where paged downloads "
            "are available, you can download larger sets of personal records in sections. "
            "Each page reflects the saved data when it was retrieved. Device-only data and "
            "organization records are handled separately. Keep downloaded files secure, "
            "because they may contain client information. Depending on applicable law, you "
            "may request access, correction, erasure or blocking, or complain to the "
            "Philippine National Privacy Commission.")),
        PolicySection(heading="Controller and service providers", body=(
            "Before this notice takes effect, Vayad must identify the responsible controller "
            "and privacy contact and approve the purposes, lawful bases, recipients, "
            "processors, permitted transfers and request-handling process.")),
    ]),
    "retention": PolicyDraft(title="Data retention policy", sections=[
        PolicySection(heading="Browser and downloaded records", body=(
            "Clear records removes the open draft and related local account data from this "
            "browser and resets device preferences. It does not erase account records held "
            "by the service. Downloaded files remain where you saved or shared them.")),
        PolicySection(heading="Recurring drafts and request history", body=(
            "Cancelling a recurring schedule stops future draft copies. Previously created "
            "drafts and run history remain in the account. Where privacy intake is available, "
            "an account deletion request starts a review. Submitting the request does not "
            "delete the account immediately.")),
        PolicySection(heading="Deleting a complete cloud draft", body=(
            "Where draft deletion is available, deleting the latest saved revision removes "
            "that draft and its earlier revisions from active storage and cancels schedules "
            "that use them. Independently saved copies remain. Vayad retains record identifiers "
            "while the account exists to prevent a delayed save from restoring deleted draft "
            "content. Copies in backups and files you download follow their own retention.")),
        PolicySection(heading="Retention and deletion decisions", body=(
            "Some records may need to remain for legal obligations, disputes or another "
            "applicable exception. Before launch, Vayad must approve record-specific "
            "retention periods, backup expiry, legal holds, access restrictions and "
            "procedures for completing and confirming deletion requests.")),
    ]),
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
