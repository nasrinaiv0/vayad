"""Verify PayMongo hosted checkout notifications for synthetic and test-mode flows."""
import hashlib
import hmac
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Annotated, Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    field_validator,
)

from .payments import (
    MAX_EVENT_BYTES,
    MAX_LEDGER_MINOR,
    SIGNATURE,
    SIGNATURE_TOLERANCE,
    TIMESTAMP,
    ProviderEvent,
    SignatureError,
)
from .provider_json import provider_object

EventId = Annotated[str, StringConstraints(pattern=r"^evt_[A-Za-z0-9]{1,100}$")]
SessionId = Annotated[str, StringConstraints(pattern=r"^cs_[A-Za-z0-9]{1,100}$")]
PaymentId = Annotated[str, StringConstraints(pattern=r"^pay_[A-Za-z0-9]{1,100}$")]
IntentId = Annotated[str, StringConstraints(pattern=r"^pi_[A-Za-z0-9]{1,100}$")]
Reference = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{1,128}$")]
MinorAmount = Annotated[int, Field(gt=0, le=MAX_LEDGER_MINOR)]
UnixTimestamp = Annotated[int, Field(ge=0, le=253402300799)]


class ProviderObject(BaseModel):
    # PayMongo can add fields. Only the explicitly modeled fields may influence settlement.
    model_config = ConfigDict(strict=True, extra="ignore")


class Money(ProviderObject):
    amount: MinorAmount
    currency: Literal["PHP"]


class IntentAttributes(Money):
    status: Literal["succeeded"]


class Intent(ProviderObject):
    id: IntentId
    type: Literal["payment_intent"]
    attributes: IntentAttributes


class PaymentAttributes(Money):
    status: str
    payment_intent_id: IntentId


class Payment(ProviderObject):
    id: PaymentId
    type: Literal["payment"]
    attributes: PaymentAttributes


class CheckoutAttributes(ProviderObject):
    reference_number: Reference
    payment_intent: Intent
    payments: Annotated[list[Payment], Field(min_length=1, max_length=20)]


class Checkout(ProviderObject):
    id: SessionId
    type: Literal["checkout_session"]
    attributes: CheckoutAttributes


class EventAttributes(ProviderObject):
    type: Literal["checkout_session.payment.paid"]
    livemode: Literal[False]
    created_at: UnixTimestamp
    data: Checkout

    @field_validator("livemode", mode="before")
    @classmethod
    def require_test_mode(cls, value: object) -> Literal[False]:
        if value is not False:
            raise ValueError("Expected an explicit test-mode event")
        return False


class Event(ProviderObject):
    id: EventId
    type: Literal["event"]
    attributes: EventAttributes


class Envelope(ProviderObject):
    data: Event


@dataclass(frozen=True)
class RegisteredCheckout:
    """Trusted checkout record created by the server, independent of webhook metadata."""

    reference_number: str
    portal_reference: str
    amount_minor: int


class PayMongoSandbox:
    name = "paymongo-sandbox"

    def __init__(self, *, merchant_id: str, webhook_secrets: tuple[bytes, ...],
                 checkouts: Mapping[str, RegisteredCheckout]) -> None:
        if (not 1 <= len(merchant_id) <= 128 or not 1 <= len(webhook_secrets) <= 2
                or any(not 16 <= len(key) <= 256 for key in webhook_secrets)):
            raise ValueError("Invalid PayMongo test endpoint configuration")
        self._merchant_id = merchant_id
        self._secrets = webhook_secrets
        self._checkouts = checkouts

    def verify(self, headers: dict[str, str], body: bytes, now: datetime) -> ProviderEvent:
        if len(body) > MAX_EVENT_BYTES or now.utcoffset() is None:
            raise SignatureError("Invalid PayMongo notification")
        values = [value for name, value in headers.items() if name.lower() == "paymongo-signature"]
        if len(values) != 1 or len(values[0]) > 256:
            raise SignatureError("Invalid PayMongo signature")
        parts = [part.strip().partition("=") for part in values[0].split(",")]
        if (len(parts) != 3 or {name for name, _, _ in parts} != {"t", "te", "li"}
                or any(sep != "=" for _, sep, _ in parts)):
            raise SignatureError("Invalid PayMongo signature")
        fields = {name: value for name, _, value in parts}
        stamp, signature = fields["t"], fields["te"]
        if (fields["li"] or not TIMESTAMP.fullmatch(stamp) or not SIGNATURE.fullmatch(signature)
                or abs(now.timestamp() - int(stamp)) > SIGNATURE_TOLERANCE.total_seconds()):
            raise SignatureError("Invalid PayMongo test signature")
        message = stamp.encode("ascii") + b"." + body
        if not any(hmac.compare_digest(hmac.new(key, message, hashlib.sha256).hexdigest(), signature)
                   for key in self._secrets):
            raise SignatureError("Invalid PayMongo test signature")
        try:
            event = Envelope.model_validate(provider_object(body)).data
        except ValueError:
            raise SignatureError("Unsupported PayMongo checkout event") from None

        checkout = event.attributes.data
        attributes = checkout.attributes
        registered = self._checkouts.get(checkout.id)
        paid = [payment for payment in attributes.payments if payment.attributes.status == "paid"]
        if (event.attributes.created_at > int(stamp) + SIGNATURE_TOLERANCE.total_seconds()
                or registered is None or not SIGNATURE.fullmatch(registered.portal_reference)
                or attributes.reference_number != registered.reference_number or len(paid) != 1
                or attributes.payment_intent.attributes.amount != registered.amount_minor):
            raise SignatureError("PayMongo event did not match a registered checkout")
        payment = paid[0]
        if (payment.attributes.amount != registered.amount_minor
                or payment.attributes.payment_intent_id != attributes.payment_intent.id):
            raise SignatureError("PayMongo payment did not match the registered amount or intent")
        return ProviderEvent(self.name, event.id, "payment.paid", payment.id, registered.portal_reference,
                             payment.attributes.amount, payment.attributes.currency,
                             datetime.fromtimestamp(event.attributes.created_at, UTC), self._merchant_id,
                             checkout.id, attributes.reference_number)
