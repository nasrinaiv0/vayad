"""Disconnect Sign in with Apple when an account is deleted.

The person confirms with Apple after a deletion request, in the Apple app or in a browser. The server exchanges that one-time code
and keeps the resulting token encrypted, with that request only. A reviewer revokes it when the
deletion is carried out. Without the operator's Apple key the route reports itself as unavailable
and the app explains how to remove Vayad in the person's Apple settings.
"""
import base64
import binascii
import logging
import os
import re
from collections.abc import Callable
from dataclasses import dataclass, field, replace
from datetime import UTC, datetime
from typing import Annotated, Any, Literal
from urllib.parse import urlencode
from uuid import UUID

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import RedirectResponse
from psycopg import Connection, Error
from psycopg.errors import InsufficientPrivilege
from pydantic import Field

from .apple_revocation import (
    ISSUER,
    AppleRevocationError,
    AppleSignInKey,
    Transport,
    exchange_code,
    revoke,
)
from .auth import VerifiedPrincipal
from .domain import ApiErrorDetail, StrictModel
from .draft_persistence import draft_database
from .personal_drafts import PersonalOwner, configured_database_url
from .provider_http import ProviderHttpTransport, ProviderTransportError

router = APIRouter(prefix="/api/v1/account/deletion")
log = logging.getLogger(__name__)

# Apple knows the app and the web by their own identifiers, and only the one that asked can use a code or a token.
AppleClient = Literal["app", "web"]
CLIENTS: dict[AppleClient, str] = {"app": "com.nasrinai.vayad", "web": "com.nasrinai.vayad.web"}
# The first byte of a stored token says who asked for it.
FORMATS: dict[AppleClient, bytes] = {"app": b"\x01", "web": b"\x02"}
NONCE_BYTES = 12
ORIGIN = re.compile(r"https://[a-z0-9.-]{1,253}")
CODE = re.compile(r"[A-Za-z0-9._~+/=-]{1,2048}")
STATE = re.compile(r"[A-Za-z0-9_-]{43}")
UNAVAILABLE = "Apple can’t be disconnected here right now"

# The one network client for Apple. Tests replace it.
transport: Transport = ProviderHttpTransport()


@dataclass(frozen=True, slots=True)
class AppleDeletionSetup:
    key: AppleSignInKey
    seal_key: bytes = field(repr=False)

    def key_for(self, client: AppleClient) -> AppleSignInKey:
        return replace(self.key, client=CLIENTS[client])

    def seal(self, request: UUID, client: AppleClient, refresh: str) -> bytes:
        nonce, form = os.urandom(NONCE_BYTES), FORMATS[client]
        return form + nonce + AESGCM(self.seal_key).encrypt(nonce, refresh.encode("ascii"), _bound(form, request))

    def open(self, request: UUID, envelope: bytes) -> tuple[AppleClient, str]:
        form, nonce, sealed = envelope[:1], envelope[1:1 + NONCE_BYTES], envelope[1 + NONCE_BYTES:]
        client = next((name for name, value in FORMATS.items() if value == form), None)
        if client is None:
            raise AppleRevocationError("The stored Apple authorization cannot be read")
        try:
            return client, AESGCM(self.seal_key).decrypt(nonce, sealed, _bound(form, request)).decode("ascii")
        except (InvalidTag, ValueError):
            raise AppleRevocationError("The stored Apple authorization cannot be read") from None


def _bound(form: bytes, request: UUID) -> bytes:
    return b"vayad-apple-deletion:" + form + request.bytes


def apple_deletion_setup() -> AppleDeletionSetup | None:
    """Read the operator's Apple settings; None when any part is missing or unusable."""
    key = AppleSignInKey(
        team=os.getenv("VAYAD_APPLE_TEAM_ID", ""), key_id=os.getenv("VAYAD_APPLE_KEY_ID", ""), client=CLIENTS["app"],
        # Some secret stores keep a multi-line key on one line.
        private_key=os.getenv("VAYAD_APPLE_PRIVATE_KEY", "").replace("\\n", "\n"),
    )
    encoded = os.getenv("VAYAD_APPLE_GRANT_KEY", "")
    try:
        seal_key = base64.b64decode(encoded + "=" * (-len(encoded) % 4), altchars=b"-_", validate=True)
        key.client_secret(datetime.now(UTC))
    except (binascii.Error, ValueError, AppleRevocationError):
        return None
    return AppleDeletionSetup(key, seal_key) if len(seal_key) == 32 else None


def web_return() -> str | None:
    """Where Apple sends a browser back to. The same address must be registered with Apple."""
    origin = os.getenv("VAYAD_PUBLIC_ORIGIN", "").rstrip("/")
    return f"{origin}{router.prefix}/apple/callback" if ORIGIN.fullmatch(origin) else None


def store_grant(db: Connection[tuple[object, ...]], principal: VerifiedPrincipal, request: UUID,
                subject: str, envelope: bytes) -> bool:
    if principal.session_id is None or principal.assurance is None:
        raise PermissionError("Verified personal account required")
    row = db.execute("select vayad_private.store_apple_deletion_grant(%s,%s,%s,%s,%s,%s)", (
        UUID(principal.subject), UUID(principal.session_id), principal.assurance, request, subject, envelope,
    )).fetchone()
    return row == (True,)


def disconnect_for_request(
    db: Connection[tuple[object, ...]], request: UUID, *, setup: AppleDeletionSetup,
    apple: Transport, clock: Callable[[], datetime] = lambda: datetime.now(UTC),
) -> bool:
    """Revoke at Apple, then erase. False means nothing is stored for a request in review.

    The caller supplies an autocommit connection acting as the privacy reviewer, so no transaction
    stays open during the call. Repeating after a crash is safe: Apple accepts an already revoked token.
    """
    row = db.execute("select vayad_private.read_apple_deletion_grant(%s)", (request,)).fetchone()
    if row is None or row[0] is None:
        return False
    if not isinstance(row[0], bytes):
        raise AppleRevocationError("The stored Apple authorization cannot be read")
    client, refresh = setup.open(request, row[0])
    revoke(refresh, key=setup.key_for(client), transport=apple, now=clock())
    if db.execute("select vayad_private.forget_apple_deletion_grant(%s)", (request,)).fetchone() != (True,):
        raise AppleRevocationError("Apple was disconnected but the stored authorization was not erased")
    return True


class AppleConfirmation(StrictModel):
    request_id: Annotated[UUID, Field(strict=False)]
    code: Annotated[str, Field(min_length=1, max_length=2048, pattern=r"^[A-Za-z0-9._~+/=-]+$", repr=False)]
    client: AppleClient = "app"


class AppleStart(StrictModel):
    """Apple's page for this person. The browser adds its own state before it goes there."""
    url: str


class AppleConfirmed(StrictModel):
    status: Literal["confirmed"] = "confirmed"


ERRORS: dict[int | str, dict[str, Any]] = {
    code: {"description": text, "model": ApiErrorDetail} for code, text in {
        401: "A verified bearer session is required",
        403: "An active personal owner session with required MFA is required",
        409: "The Apple account or deletion request does not match",
        502: "Apple did not confirm the request",
        503: "Disconnecting Apple is not set up on this deployment",
    }.items()
}


@router.get("/apple", operation_id="startAppleDeletion",
            responses={code: ERRORS[code] for code in (401, 403, 503)})
def start_apple_deletion(owner: PersonalOwner) -> AppleStart:
    back = web_return()
    if apple_deletion_setup() is None or not configured_database_url() or back is None:
        raise HTTPException(503, UNAVAILABLE)
    # Asking for no name or email lets Apple answer in the address, so nothing has to be posted from another site.
    return AppleStart(url=f"{ISSUER}/auth/authorize?" + urlencode({
        "client_id": CLIENTS["web"], "redirect_uri": back, "response_type": "code", "response_mode": "query"}))


@router.get("/apple/callback", operation_id="appleDeletionCallback", include_in_schema=False)
def apple_deletion_callback(
    code: Annotated[str | None, Query(max_length=2048)] = None, state: Annotated[str | None, Query(max_length=64)] = None,
    error: Annotated[str | None, Query(max_length=128)] = None,
) -> RedirectResponse:
    """Hand Apple's answer to the signed-in page. Nothing is exchanged or stored here."""
    if error is None and code and state and CODE.fullmatch(code) and STATE.fullmatch(state):
        answer = {"apple_code": code, "apple_state": state}
    else:
        answer = {"apple_result": "denied" if error == "user_cancelled_authorize" else "failed"}
    return RedirectResponse(f"/?{urlencode(answer)}#settings/delete", status_code=303,
                            headers={"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"})


@router.post("/apple", operation_id="confirmAppleDeletion", responses=ERRORS)
def confirm_apple_deletion(body: AppleConfirmation, owner: PersonalOwner) -> AppleConfirmed:
    setup, url = apple_deletion_setup(), configured_database_url()
    back = web_return() if body.client == "web" else None
    if setup is None or not url or (body.client == "web" and back is None):
        raise HTTPException(503, UNAVAILABLE)
    try:
        authorization = exchange_code(body.code, key=setup.key_for(body.client), transport=transport, now=datetime.now(UTC),
                                      redirect_uri=back)
    except (AppleRevocationError, ProviderTransportError):
        raise HTTPException(502, "Apple didn’t confirm this request. Try again.") from None
    envelope = setup.seal(body.request_id, body.client, authorization.refresh)
    try:
        with draft_database(url) as db:
            stored = store_grant(db, owner, body.request_id, authorization.subject, envelope)
    except (InsufficientPrivilege, PermissionError):
        raise HTTPException(403, "Active personal session required") from None
    except (Error, ValueError) as error:
        log.warning("Apple deletion storage failed (%s)", type(error).__name__)
        raise HTTPException(503, UNAVAILABLE) from None
    if not stored:
        raise HTTPException(409, "Use the Apple Account you sign in to Vayad with")
    return AppleConfirmed()
