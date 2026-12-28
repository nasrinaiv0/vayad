"""An email invitation can open only a separately provisioned reviewer workspace."""
import hmac
import json
import os
import re
from contextlib import closing
from datetime import datetime
from http.client import HTTPException as TransportError
from http.client import HTTPSConnection
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from psycopg import Error
from pydantic import Field

from . import auth
from .domain import StrictModel
from .draft_persistence import draft_database
from .guest_invoice import signed_out
from .personal_drafts import configured_database_url
from .public_pages import public_page

router = APIRouter(prefix="/api/v1/guest", tags=["guest"],
                   dependencies=[Depends(signed_out), Depends(public_page)])
DENIED = "Check your invitation or continue without it."
UNAVAILABLE = "Review access is unavailable right now."


class GuestInvitation(StrictModel):
    email: Annotated[str, Field(min_length=3, max_length=254, repr=False)]


class ReviewUser(StrictModel):
    id: UUID
    email: str


class GuestSession(StrictModel):
    access_token: str = Field(repr=False)
    refresh_token: str = Field(repr=False)
    expires_in: int
    user: ReviewUser
    valid_until: datetime


def _login(resolver: auth.SupabaseMembershipResolver, address: str, password: str) -> tuple[str, str, int, str]:
    # Only the server-defined .invalid identity goes to Auth. No redirects or privileged API key.
    with closing(HTTPSConnection(resolver.host, timeout=5)) as conn:
        conn.request("POST", "/auth/v1/token?grant_type=password",
                     body=json.dumps({"email": address, "password": password}),
                     headers={"Content-Type": "application/json", "apikey": resolver.publishable_key})
        with conn.getresponse() as response:
            if response.status != 200 or response.headers.get_content_type() != "application/json":
                raise HTTPException(503, UNAVAILABLE)
            raw = response.read(32769)
    if len(raw) > 32768:
        raise HTTPException(503, UNAVAILABLE)
    data = json.loads(raw)
    user = data["user"]
    access, refresh, seconds = data["access_token"], data["refresh_token"], data["expires_in"]
    if (user.get("email") != address or user.get("app_metadata", {}).get("vayad_review") is not True
            or user.get("factors") or user.get("is_anonymous")
            or not isinstance(access, str) or not isinstance(refresh, str) or not refresh
            or type(seconds) is not int or seconds <= 0):
        raise HTTPException(403, DENIED)
    return access, refresh, seconds, str(user["id"])


@router.post("/entry", operation_id="enterReviewWorkspace")
def enter_review(body: GuestInvitation, request: Request) -> GuestSession:
    approved = os.getenv("VAYAD_GUEST_ADMIN_EMAIL", "").strip().lower()
    machine = os.getenv("VAYAD_GUEST_REVIEW_IDENTITY", "").split(":")
    if (not re.fullmatch(r"[a-z0-9._%+'-]+@[a-z0-9.-]+\.[a-z]{2,63}", approved)
            or not hmac.compare_digest(approved.encode(), body.email.strip().lower().encode())
            or len(machine) != 3 or not auth.UUID.fullmatch(machine[0])
            or not re.fullmatch("[a-f0-9]{32}", machine[1])
            or not re.fullmatch("[A-Za-z0-9_-]{43,128}", machine[2])):
        raise HTTPException(403, DENIED)
    subject, label, secret = machine
    address = f"review-{label}@review.vayad.invalid"
    resolver = request.app.state.membership_resolver
    config = request.app.state.jwt_config
    url = configured_database_url()
    if (not url or not isinstance(resolver, auth.SupabaseMembershipResolver) or not config
            or config.issuer != f"https://{resolver.host}/auth/v1"):
        raise HTTPException(503, UNAVAILABLE)
    try:
        # Never open a provider session while paused. No database transaction spans Auth.
        # The final claim takes a shared lock and checks again after the network call.
        with draft_database(url) as db:
            if db.execute("select vayad_private.review_enabled()").fetchone() != (True,):
                raise HTTPException(403, DENIED)
        access, refresh, seconds, user_id = _login(resolver, address, secret)
        actor = auth.verify(access, "personal", config, resolver)
        if (not actor or actor.subject != subject or user_id != subject or actor.email != address
                or actor.role != "owner" or not actor.session_id or not actor.assurance
                or actor.workspace != f"personal:{subject}"):
            raise HTTPException(403, DENIED)
        with draft_database(url) as db:
            row = db.execute("select vayad_private.claim_guest_year(%s,%s,%s,%s)", (
                UUID(subject), UUID(actor.session_id), actor.assurance, address,
            )).fetchone()
            if not row or not isinstance(row[0], datetime) or row[0].tzinfo is None:
                raise HTTPException(403, DENIED)
            return GuestSession(access_token=access, refresh_token=refresh, expires_in=seconds,
                                user=ReviewUser(id=UUID(subject), email=address), valid_until=row[0])
    except (Error, OSError, TransportError, auth.MembershipUnavailable, ValueError, KeyError,
            PermissionError, TypeError, AttributeError, RecursionError):
        raise HTTPException(503, UNAVAILABLE) from None
