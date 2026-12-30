"""Common test-purchase boundaries. No database access or production grants."""
import hmac
from dataclasses import dataclass
from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from .auth import UUID as SUBJECT_PATTERN
from .auth import VerifiedPrincipal
from .provider_http import store_sandbox_available
from .provider_json import provider_object


class VerificationError(ValueError):
    """No purchase details, identifiers or provider text in diagnostics."""


@dataclass(frozen=True, slots=True)
class TestPurchaseStatus:
    plan: Literal["monthly", "annual"]
    state: str
    expires_at: datetime
    test_access: bool
    needs_acknowledgement: bool = False


def store_object(raw: bytes) -> dict[str, Any]:
    try:
        return provider_object(raw)
    except ValueError:
        raise VerificationError("Invalid store response") from None


@dataclass(frozen=True, slots=True, repr=False)
class SandboxAccount:
    play: str
    apple: UUID


def sandbox_account(identity: VerifiedPrincipal, key: bytes) -> SandboxAccount:
    """Pass only a freshly authenticated principal and a dedicated server secret."""
    if not store_sandbox_available():
        raise VerificationError("Sandbox account unavailable")
    return account_binding(identity, key)


def account_binding(identity: VerifiedPrincipal, key: bytes) -> SandboxAccount:
    """Pure opaque account identifiers. Each entry point enforces its own test boundary."""
    if (not isinstance(identity, VerifiedPrincipal)
            or not SUBJECT_PATTERN.fullmatch(identity.subject)
            or not isinstance(key, bytes) or len(key) < 32):
        raise VerificationError("Sandbox account unavailable")
    subject = UUID(identity.subject).bytes
    play = hmac.digest(key, b"vayad/play/test/v1:" + subject, "sha256")
    apple = hmac.digest(key, b"vayad/apple/test/v1:" + subject, "sha256")
    return SandboxAccount(play.hex(), UUID(bytes=apple[:16], version=8))
