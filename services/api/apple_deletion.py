"""Disconnect Sign in with Apple when an account is deleted.

The Apple app confirms with Apple after a deletion request. The server exchanges that one-time code
and keeps the resulting token encrypted, with that request only. A reviewer revokes it when the
deletion is carried out. Without the operator's Apple key the route reports itself as unavailable
and the app explains how to remove Vayad in the person's Apple settings.
"""
import base64
import binascii
import logging
import os
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Annotated, Any, Literal
from uuid import UUID

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from fastapi import APIRouter, HTTPException
from psycopg import Connection, Error
from psycopg.errors import InsufficientPrivilege
from pydantic import Field

from .apple_revocation import (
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

# The native app's identifier. Apple issues its codes to this client only.
CLIENT = "com.nasrinai.vayad"
FORMAT = b"\x01"
NONCE_BYTES = 12
UNAVAILABLE = "Apple can’t be disconnected here right now"

# The one network client for Apple. Tests replace it.
transport: Transport = ProviderHttpTransport()


@dataclass(frozen=True, slots=True)
class AppleDeletionSetup:
    key: AppleSignInKey
    seal_key: bytes = field(repr=False)

    def seal(self, request: UUID, refresh: str) -> bytes:
        nonce = os.urandom(NONCE_BYTES)
        return FORMAT + nonce + AESGCM(self.seal_key).encrypt(nonce, refresh.encode("ascii"), _bound(request))

    def open(self, request: UUID, envelope: bytes) -> str:
        if envelope[:1] != FORMAT:
            raise AppleRevocationError("The stored Apple authorization cannot be read")
        nonce, sealed = envelope[1:1 + NONCE_BYTES], envelope[1 + NONCE_BYTES:]
        try:
            return AESGCM(self.seal_key).decrypt(nonce, sealed, _bound(request)).decode("ascii")
        except (InvalidTag, ValueError):
            raise AppleRevocationError("The stored Apple authorization cannot be read") from None


def _bound(request: UUID) -> bytes:
    return b"vayad-apple-deletion:" + FORMAT + request.bytes


def apple_deletion_setup() -> AppleDeletionSetup | None:
    """Read the operator's Apple settings; None when any part is missing or unusable."""
    key = AppleSignInKey(
        team=os.getenv("VAYAD_APPLE_TEAM_ID", ""), key_id=os.getenv("VAYAD_APPLE_KEY_ID", ""), client=CLIENT,
        # Some secret stores keep a multi-line key on one line.
        private_key=os.getenv("VAYAD_APPLE_PRIVATE_KEY", "").replace("\\n", "\n"),
    )
    encoded = os.getenv("VAYAD_APPLE_GRANT_KEY", "")
    try:
        seal_key = base64.urlsafe_b64decode(encoded + "=" * (-len(encoded) % 4))
        key.client_secret(datetime.now(UTC))
    except (binascii.Error, ValueError, AppleRevocationError):
        return None
    return AppleDeletionSetup(key, seal_key) if len(seal_key) == 32 else None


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
    revoke(setup.open(request, row[0]), key=setup.key, transport=apple, now=clock())
    if db.execute("select vayad_private.forget_apple_deletion_grant(%s)", (request,)).fetchone() != (True,):
        raise AppleRevocationError("Apple was disconnected but the stored authorization was not erased")
    return True


class AppleConfirmation(StrictModel):
    request_id: Annotated[UUID, Field(strict=False)]
    code: Annotated[str, Field(min_length=1, max_length=2048, pattern=r"^[A-Za-z0-9._~+/=-]+$", repr=False)]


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


@router.post("/apple", operation_id="confirmAppleDeletion", responses=ERRORS)
def confirm_apple_deletion(body: AppleConfirmation, owner: PersonalOwner) -> AppleConfirmed:
    setup, url = apple_deletion_setup(), configured_database_url()
    if setup is None or not url:
        raise HTTPException(503, UNAVAILABLE)
    try:
        authorization = exchange_code(body.code, key=setup.key, transport=transport, now=datetime.now(UTC))
    except (AppleRevocationError, ProviderTransportError):
        raise HTTPException(502, "Apple didn’t confirm this request. Try again.") from None
    envelope = setup.seal(body.request_id, authorization.refresh)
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
