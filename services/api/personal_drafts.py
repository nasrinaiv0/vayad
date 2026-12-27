"""Private HTTP boundary for complete, immutable draft snapshots."""
import logging
import os
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response
from psycopg import Connection, Error
from psycopg.errors import (
    CheckViolation,
    ForeignKeyViolation,
    InsufficientPrivilege,
    ProgramLimitExceeded,
    UniqueViolation,
)
from pydantic import Field

from .auth import Identity, VerifiedPrincipal, require_subscription
from .domain import ApiErrorDetail
from .draft_persistence import (
    CompleteDraft,
    DraftInputError,
    LegacyDraft,
    PersonalSummary,
    delete_personal_draft,
    draft_database,
    export_personal_page,
    read_personal_draft,
    read_personal_summary,
    save_personal_draft,
    validate_draft_database_url,
)
from .draft_snapshots import DraftContent
from .personal_export import ExportSection, PersonalRecordsPage

DRAFTS_PATH = "/api/v1/personal/drafts"
router = APIRouter(prefix=DRAFTS_PATH, responses={
    401: {"description": "A verified bearer session is required"},
    403: {"description": "An active personal owner session with required MFA is required"},
    503: {"description": "Complete draft storage is unavailable"},
})
records_router = APIRouter(prefix="/api/v1/personal/records", responses=router.responses)
summary_router = APIRouter(prefix="/api/v1/personal", responses={
    code: {**response, "model": ApiErrorDetail}
    for code, response in router.responses.items()
})
log = logging.getLogger(__name__)
NUMBER_USED = "This invoice number is already used. Choose another one."
# The apps show these words as they are.
CURRENCY_PAID = "This invoice has recorded payments. Keep its currency, or remove the payments first."


def configured_database_url() -> str:
    if os.getenv("VAYAD_COMPLETE_DRAFTS_ENABLED") != "1":
        return ""
    url = os.getenv("VAYAD_DRAFT_DATABASE_URL", "").strip()
    if not url:
        return ""
    try:
        validate_draft_database_url(url)
    except ValueError:
        return ""
    return url


def privacy_configured() -> bool:
    return os.getenv("VAYAD_DRAFT_PRIVACY_ENABLED") == "1" and bool(configured_database_url())


def summary_configured() -> bool:
    return os.getenv("VAYAD_PERSONAL_SUMMARY_ENABLED") == "1" and bool(configured_database_url())


def require_owner(identity: Identity) -> VerifiedPrincipal:
    if identity is None:
        raise HTTPException(401, "Verified session required", headers={"WWW-Authenticate": "Bearer"})
    if identity.workspace != f"personal:{identity.subject}" or identity.role != "owner":
        raise HTTPException(403, "Personal owner session required")
    return identity


PersonalOwner = Annotated[VerifiedPrincipal, Depends(require_owner)]


@contextmanager
def storage() -> Iterator[Connection[tuple[object, ...]]]:
    url = configured_database_url()
    if not url:
        raise HTTPException(503, "Complete draft storage is unavailable")
    try:
        with draft_database(url) as db:
            yield db
    except (InsufficientPrivilege, PermissionError):
        raise HTTPException(403, "Active personal session required") from None
    except UniqueViolation as exc:
        if exc.diag.constraint_name == "invoice_number_used":
            # The invoice has to be changed. After 409 the apps from before this rule would send the same number again.
            raise HTTPException(422, NUMBER_USED) from None
        raise HTTPException(409, "Draft identifier or revision conflict") from None
    except CheckViolation as exc:
        if exc.diag.constraint_name == "invoice_currency_paid":
            raise HTTPException(422, CURRENCY_PAID) from None
        log.warning("Complete draft storage failed (%s)", type(exc).__name__)
        raise HTTPException(503, "Complete draft storage is unavailable") from None
    except ForeignKeyViolation:
        raise HTTPException(404, "Previous complete draft not found") from None
    except DraftInputError:
        raise HTTPException(422, "Invalid complete draft content") from None
    except (Error, ValueError) as exc:
        log.warning("Complete draft storage failed (%s)", type(exc).__name__)
        raise HTTPException(503, "Complete draft storage is unavailable") from None


@router.post("/{draft_id}", operation_id="saveCompletePersonalDraft",
             dependencies=[Depends(require_subscription)],
             responses={
                 404: {"description": "Previous complete draft is unavailable in the active account"},
                 403: {"description": "Cloud storage requires an active subscription"},
                 409: {"description": "The identifier conflicts or the prior revision changed"},
             })
def save(draft_id: UUID, content: DraftContent, actor: PersonalOwner) -> CompleteDraft:
    """Save a snapshot, append to an expected revision, or replay the same UUID and content.

    Send a bearer access token and set X-Vayad-Workspace to personal.
    """
    # Premium designs are unlocked only by a plan; the browser gate is presentation only.
    if content.presentation is not None and content.presentation.design is not None and not actor.premium:
        raise HTTPException(403, "Active premium subscription required for the selected design")
    if content.payment_methods and not actor.premium:
        raise HTTPException(403, "Active premium subscription required for payment methods")
    with storage() as db:
        snapshot = save_personal_draft(db, principal=actor, draft_id=draft_id, content=content)
    return CompleteDraft(snapshot=snapshot)


@router.get("/{draft_id}", operation_id="getCompletePersonalDraft",
            dependencies=[Depends(require_subscription)],
            responses={404: {"description": "Draft does not exist in the active account"}})
def load(draft_id: UUID, actor: PersonalOwner) -> Annotated[
    CompleteDraft | LegacyDraft, Field(discriminator="status")
]:
    """Read an owned draft. Legacy drafts report status without fabricated inputs.

    Send a bearer access token and set X-Vayad-Workspace to personal.
    """
    with storage() as db:
        draft = read_personal_draft(db, principal=actor, draft_id=draft_id)
    if draft is None:
        raise HTTPException(404, "Draft not found")
    return draft


@router.delete("/{draft_id}", operation_id="deleteCompletePersonalDraft", status_code=204,
               responses={
                   404: {"description": "Complete draft is unavailable in this account"},
                   409: {"description": "A newer revision must be reviewed before deletion"},
               })
def delete(draft_id: UUID, actor: PersonalOwner) -> Response:
    """Remove an owned complete draft using its latest revision identifier."""
    if not privacy_configured():
        raise HTTPException(503, "Complete draft deletion is unavailable")
    with storage() as db:
        outcome = delete_personal_draft(db, principal=actor, draft_id=draft_id)
    if outcome == "missing":
        raise HTTPException(404, "Complete draft not found")
    if outcome == "stale":
        raise HTTPException(409, "Review the latest draft revision before deleting")
    return Response(status_code=204)


@records_router.get("/{section}", operation_id="exportPersonalRecordsPage")
def export_records(section: ExportSection, actor: PersonalOwner,
                   after: UUID | None = None) -> PersonalRecordsPage:
    """Return one bounded, account-private records page in UUID order."""
    if not privacy_configured():
        raise HTTPException(503, "Paged personal export is unavailable")
    with storage() as db:
        return export_personal_page(db, principal=actor, section=section, after=after)



@summary_router.get("/summary", operation_id="getPersonalSummary", responses={
    422: {"description": "Unsupported period or summary exceeds the bounded window",
          "model": ApiErrorDetail},
})
def personal_summary(actor: PersonalOwner, period: Literal["7d", "30d", "90d"] = "30d") -> PersonalSummary:
    """Read a private provisional summary of current personal draft revisions by currency."""
    if not summary_configured():
        raise HTTPException(503, "Personal summary is unavailable")
    with storage() as db:
        try:
            return read_personal_summary(db, principal=actor, days=int(period[:-1]))
        except ProgramLimitExceeded:
            raise HTTPException(422, "Summary exceeds the limit for this account or period") from None
