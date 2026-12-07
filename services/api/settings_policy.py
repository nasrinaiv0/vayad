"""Public draft content. Review status is deliberately independent of currency and locale."""
from typing import Literal

from fastapi import APIRouter

from .domain import StrictModel

DocumentId = Literal["terms-of-service", "privacy-policy", "retention"]


class PolicySection(StrictModel):
    heading: str
    body: str


class PolicyDraft(StrictModel):
    title: str
    version: Literal["2026-12-07-review.2"] = "2026-12-07-review.2"
    status: Literal["review-draft"] = "review-draft"
    sections: list[PolicySection]


class MarketReview(StrictModel):
    region: Literal["PH"] = "PH"
    name: Literal["Philippines"] = "Philippines"
    stage: Literal["under-review"] = "under-review"
    tax_issuance: Literal[False] = False
    payment_collection: Literal[False] = False


DOCUMENTS: dict[DocumentId, PolicyDraft] = {
    "terms-of-service": PolicyDraft(title="Terms of Service", sections=[
        PolicySection(heading="Draft workspace", body=(
            "Vayad lets you prepare invoice drafts, review calculations, and organize clients. "
            "Drafts and sample PDFs are for review and are not valid tax invoices. Review "
            "customers, amounts and rates before sharing a draft.")),
        PolicySection(heading="Recurring drafts", body=(
            "A recurring schedule copies the saved draft's currency, quantities and prices "
            "when the draft runner is available. Pausing or cancelling stops future copies. "
            "Existing copies remain in your account for review.")),
        PolicySection(heading="Workspace access", body=(
            "Use an account you are authorized to use. Enter client information only when you "
            "have a lawful reason to process it. Workspace permissions determine who can "
            "view and change shared information.")),
        PolicySection(heading="Launch review", body=(
            "The contracting entity, service contact, billing terms, consumer rights and "
            "dispute process must be confirmed before these terms take effect.")),
    ]),
    "privacy-policy": PolicyDraft(title="Privacy Policy", sections=[
        PolicySection(heading="Data in the draft workspace", body=(
            "Vayad uses account and workspace information to authenticate users and apply "
            "access permissions. The web app stores device preferences and the open draft in "
            "your browser. An open draft can contain a client name, notes and line items.")),
        PolicySection(heading="Service processing", body=(
            "The service receives draft line descriptions, quantities, prices, discounts and "
            "tax inputs to calculate totals. Signed-in customers can save draft line quantities "
            "and prices and store private client records, recurring draft schedules and run history. The proposed full-draft storage path would also retain descriptions, client names, notes, dates, taxes and discounts; it remains disabled pending migration and integration. On Apple "
            "devices, App Lock uses system authentication. Vayad does not receive biometric data. "
            "Onboarding may include a business or personal name, contact details, address, logo, "
            "tax identifier, optional bank/account information and chosen design. A profile may be "
            "stored in the private account and in browser storage. The optional design provider must "
            "remain disabled until approved; only a category, style and palette may be sent after "
            "identity and quota checks, never invoice contents, contacts or bank details.")),
        PolicySection(heading="Personal records download", body=(
            "You can download a copy of saved personal drafts, client contacts, draft schedules, "
            "run history and privacy requests within the service's direct download limits. Organization "
            "records and device-only information are handled separately. The backend candidate includes "
            "the owner profile in its records response; complete frontend download verification is pending.")),
        PolicySection(heading="Rights and contact", body=(
            "Rights may include access, correction, erasure or blocking, and a complaint with "
            "the Philippine National Privacy Commission where applicable. Confirm the controller, "
            "privacy contact, purposes and lawful bases, processors, transfers and request "
            "response process before this notice takes effect.")),
    ]),
    "retention": PolicyDraft(title="Data retention policy", sections=[
        PolicySection(heading="Device records", body=(
            "Clear records removes the open draft for the current account and resets browser "
            "preferences. Downloaded exports and backups stay on the device or service where "
            "you saved them. If you cancel a recurring schedule, previously created drafts "
            "and their run history stay in your account.")),
        PolicySection(heading="Account and statutory records", body=(
            "A deletion request starts a review. Some records may need to be retained for a "
            "legal obligation or another applicable exception. Vayad must confirm record-specific "
            "retention periods, backup expiry, legal holds and deletion procedures before release.")),
    ]),
}

router = APIRouter(prefix="/api/v1/settings", tags=["settings"])


@router.get("/markets", operation_id="listSettingsMarkets")
def markets() -> list[MarketReview]:
    return [MarketReview()]


@router.get("/policies/{document}", operation_id="getSettingsPolicy")
def policy(document: DocumentId) -> PolicyDraft:
    return DOCUMENTS[document]
