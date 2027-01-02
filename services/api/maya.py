"""Maya sandbox checkout confirmation using a separate authenticated payment inquiry."""
from __future__ import annotations

import base64
import hashlib
import re
from collections.abc import Mapping
from dataclasses import dataclass
from decimal import Decimal
from typing import Annotated, Literal, Protocol
from uuid import UUID

from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    field_validator,
)

from .payments import MAX_EVENT_BYTES, SIGNATURE, ProviderEvent
from .provider_json import provider_object

MAYA_SANDBOX_PAYMENTS = "https://pg-sandbox.paymaya.com/payments/v1/payments"


class MayaNotConfirmed(ValueError):
    """The inquiry did not establish paid evidence for a registered checkout."""


class InquiryTransport(Protocol):
    """An authenticated HTTPS GET restricted to the fixed sandbox origin, without redirects."""

    def get(self, url: str, *, headers: dict[str, str]) -> tuple[int, bytes]: ...


class MayaCallback(BaseModel):
    model_config = ConfigDict(strict=True, extra="ignore")

    id: UUID


class MayaPaidInquiry(BaseModel):
    model_config = ConfigDict(strict=True, extra="ignore")

    id: UUID
    is_paid: Annotated[Literal[True], Field(alias="isPaid")]
    status: Literal["PAYMENT_SUCCESS"]
    amount: Annotated[str, StringConstraints(pattern=r"^[0-9]{1,12}(\.[0-9]{1,2})?$")]
    currency: Literal["PHP"]
    reference: Annotated[str, Field(alias="requestReferenceNumber", min_length=1, max_length=128)]
    updated_at: Annotated[AwareDatetime, Field(alias="updatedAt")]

    @field_validator("is_paid", mode="before")
    @classmethod
    def explicitly_paid(cls, value: object) -> Literal[True]:
        if value is not True:
            raise ValueError("Expected explicit Maya paid confirmation")
        return True


@dataclass(frozen=True)
class MayaCheckoutRegistration:
    reference: str
    portal_reference: str
    amount_minor: int


class MayaSandbox:
    name = "maya-sandbox"

    def __init__(self, *, merchant_id: str, merchant_secret: str,
                 checkouts: Mapping[UUID, MayaCheckoutRegistration], transport: InquiryTransport) -> None:
        if not 1 <= len(merchant_id) <= 128 or not re.fullmatch(r"[A-Za-z0-9_]{1,256}", merchant_secret):
            raise ValueError("Invalid Maya sandbox merchant configuration")
        self._merchant_id = merchant_id
        self._secret = merchant_secret
        self._checkouts = checkouts
        self._transport = transport

    def confirm(self, callback: bytes) -> ProviderEvent:
        if len(callback) > MAX_EVENT_BYTES:
            raise MayaNotConfirmed("Invalid Maya checkout notice")
        try:
            # Reject duplicate keys before Pydantic's strict JSON UUID/date handling.
            provider_object(callback)
            payment_id = MayaCallback.model_validate_json(callback).id
        except ValueError:
            raise MayaNotConfirmed("Invalid Maya checkout notice") from None
        registration = self._checkouts.get(payment_id)
        if registration is None or not SIGNATURE.fullmatch(registration.portal_reference):
            raise MayaNotConfirmed("Maya checkout is not registered")

        basic = base64.b64encode((self._secret + ":").encode("ascii")).decode("ascii")
        try:
            status, body = self._transport.get(
                f"{MAYA_SANDBOX_PAYMENTS}/{payment_id}", headers={"Authorization": "Basic " + basic},
            )
        except OSError:
            raise MayaNotConfirmed("Maya payment inquiry is unavailable") from None
        if status != 200 or len(body) > MAX_EVENT_BYTES:
            raise MayaNotConfirmed("Maya payment inquiry did not confirm payment")
        try:
            provider_object(body)
            verified = MayaPaidInquiry.model_validate_json(body)
        except ValueError:
            raise MayaNotConfirmed("Maya payment inquiry did not confirm payment") from None

        minor = int(Decimal(verified.amount) * 100)
        if (verified.id != payment_id or registration.reference != verified.reference
                or minor <= 0 or minor != registration.amount_minor):
            raise MayaNotConfirmed("Maya payment did not match the registered checkout")
        event_id = hashlib.sha256(f"{self._merchant_id}:{payment_id}:paid".encode()).hexdigest()
        return ProviderEvent(self.name, event_id, "payment.paid", str(payment_id),
                             registration.portal_reference, minor, verified.currency,
                             verified.updated_at, self._merchant_id, str(payment_id), verified.reference)
