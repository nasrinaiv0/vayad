"""Validate Play test purchases. Only a verified license-test order may be acknowledged."""
import hmac
import re
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Literal

from .auth import VerifiedPrincipal
from .provider_http import ProviderHttpTransport, ProviderTransportError, store_sandbox_available
from .store_billing import (
    TestPurchaseStatus,
    VerificationError,
    sandbox_account,
    store_object,
)

__all__ = ["PlaySandbox", "TestPurchaseStatus", "VerificationError"]


def _timestamp(value: object) -> datetime:
    # Google timestamps are RFC 3339, with up to nine fractional digits.
    if not isinstance(value, str) or not re.fullmatch(
        r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{1,9})?Z", value,
    ):
        raise VerificationError("Invalid Play timestamp")
    # datetime drops nanoseconds. Round *up* to the first representable clock tick
    # on or after either boundary, preserving start <= now < expiry at microsecond precision.
    stamp = datetime.fromisoformat(value)
    tail = value.removesuffix("Z").partition(".")[2][6:]
    return stamp + timedelta(microseconds=1) if tail.strip("0") else stamp


@dataclass(frozen=True, slots=True)
class PlaySandbox:
    """Trusted server catalog. Do not populate this from a client request."""
    product: str
    monthly_base_plan: str
    annual_base_plan: str

    def __post_init__(self) -> None:
        if (not re.fullmatch(r"[a-z0-9][a-z0-9._]{0,39}", self.product)
                or self.monthly_base_plan == self.annual_base_plan
                or any(not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,62}", plan)
                       for plan in (self.monthly_base_plan, self.annual_base_plan))):
            raise VerificationError("Invalid Play test catalog")

    def restore(
        self, purchase_token: str, *, access_token: str, identity: VerifiedPrincipal,
        binding_key: bytes, now: datetime,
    ) -> TestPurchaseStatus:
        account = sandbox_account(identity, binding_key)
        return self.inspect(purchase_token, access_token=access_token,
                            expected_account=account.play, now=now)

    def inspect(
        self, purchase_token: str, *, access_token: str, expected_account: str, now: datetime,
    ) -> TestPurchaseStatus:
        """Use server-known account binding and time. Re-query for each new observation."""
        if (not store_sandbox_available()
                or now.utcoffset() is None or not re.fullmatch(r"[a-f0-9]{64}", expected_account)):
            raise VerificationError("Play test lookup unavailable")
        return self._lookup(purchase_token, access_token=access_token,
                            expected_account=expected_account, now=now,
                            http=ProviderHttpTransport(), track=False)

    def license_test(
        self, purchase_token: str, *, access_token: str, expected_account: str, now: datetime,
        http: ProviderHttpTransport,
    ) -> TestPurchaseStatus:
        """Never acknowledge a live purchase. Re-read after a write and on every restore."""
        def lookup() -> TestPurchaseStatus:
            return self._lookup(purchase_token, access_token=access_token,
                                expected_account=expected_account, now=now, http=http, track=True)

        result = lookup()
        if result.needs_acknowledgement:
            http.acknowledge_play_test(purchase_token, product=self.product, access_token=access_token)
            result = lookup()
            if result.needs_acknowledgement:
                raise VerificationError("Test acknowledgment still pending")
        return result

    def _lookup(
        self, purchase_token: str, *, access_token: str, expected_account: str, now: datetime,
        http: ProviderHttpTransport, track: bool,
    ) -> TestPurchaseStatus:
        try:
            raw = http.play_test_purchase(purchase_token, access_token=access_token, track=track)
            data = store_object(raw)
            if (not isinstance(data, dict) or data.get("testPurchase") != {}
                    or data["kind"] != "androidpublisher#subscriptionPurchaseV2"
                    or "linkedPurchaseToken" in data):
                raise VerificationError("Unsupported purchase")
            account = data["externalAccountIdentifiers"]["obfuscatedExternalAccountId"]
            if not isinstance(account, str) or not hmac.compare_digest(account, expected_account):
                raise VerificationError("Account mismatch")
            lines = data["lineItems"]
            if not isinstance(lines, list) or len(lines) != 1:
                raise VerificationError("Unsupported purchase items")
            line = lines[0]
            if line["productId"] != self.product or any(key in line for key in (
                "prepaidPlan", "deferredItemReplacement", "deferredItemRemoval", "itemReplacement",
            )):
                raise VerificationError("Unsupported product")
            plan: Literal["monthly", "annual"]
            if track and "offerId" in line["offerDetails"]:
                raise VerificationError("Unsupported promotional offer")
            base = line["offerDetails"]["basePlanId"]
            if base == self.monthly_base_plan:
                plan = "monthly"
            elif base == self.annual_base_plan:
                plan = "annual"
            else:
                raise VerificationError("Unsupported plan")
            renews = line["autoRenewingPlan"].get("autoRenewEnabled", False)
            if not isinstance(renews, bool):
                raise VerificationError("Invalid renewal state")
            start = _timestamp(data["startTime"])
            end = _timestamp(line["expiryTime"])
            state = data["subscriptionState"]
            if state not in {
                "SUBSCRIPTION_STATE_ACTIVE", "SUBSCRIPTION_STATE_IN_GRACE_PERIOD",
                "SUBSCRIPTION_STATE_CANCELED", "SUBSCRIPTION_STATE_ON_HOLD",
                "SUBSCRIPTION_STATE_PAUSED", "SUBSCRIPTION_STATE_PENDING",
                "SUBSCRIPTION_STATE_PENDING_PURCHASE_CANCELED", "SUBSCRIPTION_STATE_EXPIRED",
            }:
                raise VerificationError("Unknown subscription state")
            order = line.get("latestSuccessfulOrderId")
            if start >= end:
                raise VerificationError("Invalid purchase interval")
            ack = data["acknowledgementState"]
            if ack not in {"ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED", "ACKNOWLEDGEMENT_STATE_PENDING"}:
                raise VerificationError("Unknown acknowledgment state")
            eligible = (
                start <= now.astimezone(UTC) < end
                and isinstance(order, str) and bool(order.strip())
                and ((state in {"SUBSCRIPTION_STATE_ACTIVE", "SUBSCRIPTION_STATE_IN_GRACE_PERIOD"}
                      and renews) or (state == "SUBSCRIPTION_STATE_CANCELED" and not renews))
            )
            acknowledged = ack == "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED"
            needs_ack = track and eligible and state == "SUBSCRIPTION_STATE_ACTIVE" and not acknowledged
            return TestPurchaseStatus(plan, state, end, eligible and acknowledged, needs_ack)
        except (ProviderTransportError, ValueError, KeyError, AttributeError, TypeError,
                OverflowError, RecursionError):
            raise VerificationError("Play test purchase could not be verified") from None
