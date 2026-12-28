"""Redeem one complimentary year for the verified account selected by the operator."""
import os
import re
from datetime import datetime
from uuid import UUID

from fastapi import APIRouter, HTTPException
from psycopg import Error
from psycopg.errors import InsufficientPrivilege

from .domain import StrictModel
from .draft_persistence import draft_database
from .personal_drafts import PersonalOwner, configured_database_url

router = APIRouter(prefix="/api/v1/account", tags=["account"])
UNAVAILABLE = "The complimentary year is unavailable right now."
INELIGIBLE = "This account can’t redeem this offer."


class GuestYearRequest(StrictModel):
    """No account selector, address, duration or privileges come from the browser."""


class GuestYear(StrictModel):
    valid_until: datetime


@router.post("/guest-year", operation_id="claimGuestYear", responses={
    401: {"description": "Sign in first"}, 403: {"description": "Not eligible"},
    409: {"description": "Offer already used or another plan is on this account"},
    503: {"description": "Offer unavailable"},
})
def claim_guest_year(body: GuestYearRequest, actor: PersonalOwner) -> GuestYear:
    if not actor.session_id or actor.assurance not in ("aal1", "aal2"):
        raise HTTPException(403, INELIGIBLE)
    address = os.getenv("VAYAD_GUEST_ADMIN_EMAIL", "").strip().lower()
    if len(address) > 254 or not re.fullmatch(r"[a-z0-9._%+'-]+@[a-z0-9.-]+\.[a-z]{2,63}", address):
        raise HTTPException(503, UNAVAILABLE)
    # An address in a freshly signed JWT is necessary but insufficient. The database also checks
    # the current confirmed address and session before inserting the one non-renewing entitlement.
    if not actor.email or actor.email.lower() != address:
        raise HTTPException(403, INELIGIBLE)
    url = configured_database_url()
    if not url:
        raise HTTPException(503, UNAVAILABLE)
    try:
        with draft_database(url) as db:
            row = db.execute("select vayad_private.claim_guest_year(%s,%s,%s,%s)", (
                UUID(actor.subject), UUID(actor.session_id), actor.assurance, address,
            )).fetchone()
            if row is None or row[0] is None:
                raise HTTPException(409, INELIGIBLE)
            if not isinstance(row[0], datetime) or row[0].tzinfo is None:
                raise HTTPException(503, UNAVAILABLE)
            return GuestYear(valid_until=row[0])
    except (InsufficientPrivilege, PermissionError, ValueError):
        raise HTTPException(403, INELIGIBLE) from None
    except Error:
        raise HTTPException(503, UNAVAILABLE) from None
