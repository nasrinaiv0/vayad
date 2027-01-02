"""Production store evidence. Notifications are a request to refresh, never a grant."""
import base64
import hmac
import os
import re
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any, Literal
from uuid import UUID

import jwt
from appstoreserverlibrary.models.Environment import Environment
from appstoreserverlibrary.signed_data_verifier import SignedDataVerifier, VerificationException
from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from .apple_billing import BUNDLE, STATES, AppleSandbox, _single, _time
from .auth import load_jwks
from .play_billing import PlaySandbox, _timestamp
from .store_billing import VerificationError, store_object

Platform = Literal["apple", "play"]
Period = Literal["monthly", "annual"]
PLAY_AUDIENCE = "https://vayad.nasrinai.com/api/v1/store/notifications/play"
PLAY_TOKEN = re.compile(r"[A-Za-z0-9._~-]{1,4096}")
APPLE_ID = re.compile(r"[1-9][0-9]{0,31}")
INVALID = "Unconfirmed production purchase"
BAD_DATA = (ValueError, TypeError, KeyError, AttributeError, OverflowError, RecursionError,
            VerificationException, jwt.PyJWTError)


def reference(store: Platform, value: object) -> str:
    pattern = APPLE_ID if store == "apple" else PLAY_TOKEN
    if not isinstance(value, str) or not pattern.fullmatch(value) or value in (".", ".."):
        raise VerificationError(INVALID)
    return value


@dataclass(frozen=True, slots=True, repr=False)
class Vault:
    """Separate account bindings, reference fingerprints and authenticated ciphertext."""
    binding: bytes
    cipher: bytes

    def __post_init__(self) -> None:
        if len(self.binding) != 32 or len(self.cipher) != 32 or self.binding == self.cipher:
            raise VerificationError("Invalid store keys")

    def _tag(self, store: Platform, kind: str, raw: bytes) -> bytes:
        return hmac.digest(self.binding, f"vayad/{store}/live/{kind}/v1:".encode() + raw, "sha256")

    def account(self, store: Platform, owner: str) -> str:
        value = self._tag(store, "account", UUID(owner).bytes)
        return str(UUID(bytes=value[:16], version=4)) if store == "apple" else value.hex()

    def fingerprint(self, store: Platform, value: str) -> bytes:
        return self._tag(store, "purchase", reference(store, value).encode("ascii"))

    def delivery(self, store: Platform, message: str) -> bytes:
        return self._tag(store, "notification", message.encode("ascii"))

    def seal(self, store: Platform, value: str) -> bytes:
        nonce = os.urandom(12)
        aad = store.encode() + self.fingerprint(store, value)
        return nonce + AESGCM(self.cipher).encrypt(nonce, value.encode("ascii"), aad)

    def open(self, store: Platform, tag: bytes, sealed: bytes) -> str:
        try:
            plain = AESGCM(self.cipher).decrypt(sealed[:12], sealed[12:], store.encode() + tag)
            value = plain.decode("ascii")
            if not hmac.compare_digest(tag, self.fingerprint(store, value)):
                raise ValueError
            return value
        except (ValueError, InvalidTag):
            raise VerificationError("Store reference unavailable") from None


@dataclass(frozen=True, slots=True, repr=False)
class Observation:
    account: str
    plan: Period
    state: str
    start: datetime
    end: datetime
    active: bool
    ack: bool = False
    linked: str | None = None


def play_status(catalog: PlaySandbox, token: str, data: dict[str, Any], now: datetime) -> Observation:
    """Only subscriptionsv2.get from the fixed production package can supply data."""
    try:
        reference("play", token)
        if data["kind"] != "androidpublisher#subscriptionPurchaseV2" or "testPurchase" in data:
            raise VerificationError(INVALID)
        account = data["externalAccountIdentifiers"]["obfuscatedExternalAccountId"]
        if not re.fullmatch("[a-f0-9]{64}", account):
            raise VerificationError(INVALID)
        item = _single(data["lineItems"])
        if (item["productId"] != catalog.product or "prepaidPlan" in item
                or "offerId" in item["offerDetails"] or "installmentDetails" in item["autoRenewingPlan"]):
            raise VerificationError(INVALID)
        base = item["offerDetails"]["basePlanId"]
        plan: Period
        if base == catalog.monthly_base_plan:
            plan = "monthly"
        elif base == catalog.annual_base_plan:
            plan = "annual"
        else:
            raise VerificationError(INVALID)
        state = data["subscriptionState"]
        allowed = {"SUBSCRIPTION_STATE_ACTIVE", "SUBSCRIPTION_STATE_CANCELED",
                   "SUBSCRIPTION_STATE_IN_GRACE_PERIOD", "SUBSCRIPTION_STATE_PAUSED",
                   "SUBSCRIPTION_STATE_ON_HOLD", "SUBSCRIPTION_STATE_EXPIRED"}
        if state not in allowed:
            # Pending purchases have not replaced an existing plan.
            raise VerificationError(INVALID)
        start, end = _timestamp(data["startTime"]), _timestamp(item["expiryTime"])
        ack = data["acknowledgementState"]
        renews = item["autoRenewingPlan"].get("autoRenewEnabled", False)
        if (type(renews) is not bool or start > now or start >= end or
                ack not in {"ACKNOWLEDGEMENT_STATE_PENDING", "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED"}):
            raise VerificationError(INVALID)
        status = state.removeprefix("SUBSCRIPTION_STATE_")
        active = status in {"ACTIVE", "IN_GRACE_PERIOD", "CANCELED"} and now < end
        order = item.get("latestSuccessfulOrderId")
        if active and (not isinstance(order, str) or not order.strip()):
            raise VerificationError(INVALID)
        linked = None
        if "linkedPurchaseToken" in data:
            linked = reference("play", data["linkedPurchaseToken"])
            if linked == token:
                raise VerificationError(INVALID)
        return Observation(account, plan, status, start, end, active,
                           active and ack == "ACKNOWLEDGEMENT_STATE_PENDING", linked)
    except BAD_DATA:
        raise VerificationError(INVALID) from None


def _verifier(catalog: AppleSandbox, app_id: int) -> SignedDataVerifier:
    return SignedDataVerifier([catalog.root_der], True, Environment.PRODUCTION, BUNDLE, app_id)


def _verified(verifier: SignedDataVerifier, token: str,
              kind: Literal["transaction", "renewal", "notice"]) -> dict[str, Any]:
    if (len(token) > 100_000 or
            not re.fullmatch(r"[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+){2}", token)):
        raise VerificationError(INVALID)
    header = store_object(jwt.utils.base64url_decode(token.split(".")[0]))
    if header.get("alg") != "ES256" or "crit" in header or "b64" in header:
        raise VerificationError(INVALID)
    # Apple's verifier checks the certificate chain and online revocation status.
    # Read the verified JSON again to reject duplicate fields and implicit type conversions.
    if kind == "transaction":
        verifier.verify_and_decode_transaction(token)
    elif kind == "renewal":
        verifier.verify_and_decode_renewal_info(token)
    else:
        verifier.verify_and_decode_notification(token)
    return store_object(jwt.utils.base64url_decode(token.split(".")[1]))


def _app(data: dict[str, Any], app_id: int) -> None:
    if (data["bundleId"] != BUNDLE or data["environment"] != "Production"
            or type(data["appAppleId"]) is not int or data["appAppleId"] != app_id):
        raise VerificationError(INVALID)


def apple_status(catalog: AppleSandbox, app_id: int, original: str, transaction: str | None,
                 data: dict[str, Any], now: datetime) -> Observation:
    try:
        reference("apple", original)
        _app(data, app_id)
        group = _single(data["data"])
        last = _single(group["lastTransactions"])
        number = last["status"]
        if (type(number) is not int or number not in STATES
                or group["subscriptionGroupIdentifier"] != catalog.group
                or last["originalTransactionId"] != original):
            raise VerificationError(INVALID)
        verifier = _verifier(catalog, app_id)
        tx = _verified(verifier, last["signedTransactionInfo"], "transaction")
        latest = reference("apple", tx["transactionId"])
        if (tx["bundleId"] != BUNDLE or tx["environment"] != "Production"
                or tx["originalTransactionId"] != original
                or tx["type"] != "Auto-Renewable Subscription"
                or tx["inAppOwnershipType"] != "PURCHASED"
                or tx["subscriptionGroupIdentifier"] != catalog.group
                or transaction is not None and transaction != latest):
            raise VerificationError(INVALID)
        account = str(UUID(tx["appAccountToken"]))
        plan: Period
        if tx["productId"] == catalog.monthly_product:
            plan = "monthly"
        elif tx["productId"] == catalog.annual_product:
            plan = "annual"
        else:
            raise VerificationError(INVALID)
        start, end = _time(tx["purchaseDate"]), _time(tx["expiresDate"])
        ceiling = now + timedelta(minutes=1)
        if start >= end or not start <= _time(tx["signedDate"]) <= ceiling:
            raise VerificationError(INVALID)
        state = STATES[number]
        eligible = number == 1
        if "signedRenewalInfo" in last:
            renewal = _verified(verifier, last["signedRenewalInfo"], "renewal")
            renews = renewal["autoRenewStatus"]
            if (renewal["environment"] != "Production" or renewal["originalTransactionId"] != original
                    or renewal["productId"] != tx["productId"]
                    or type(renews) is not int or renews not in (0, 1)
                    or not start <= _time(renewal["signedDate"]) <= ceiling):
                raise VerificationError(INVALID)
            if number == 1 and not renews:
                state = "CANCELED"
            if number == 4:
                end = _time(renewal["gracePeriodExpiresDate"])
                eligible = True
        if "revocationDate" in tx or "revocationReason" in tx:
            state, eligible = "REVOKED", False
        if tx.get("isUpgraded", False) is not False:
            state, eligible = "UPGRADED", False
        return Observation(account, plan, state, start, end, eligible and start <= now < end)
    except BAD_DATA:
        raise VerificationError(INVALID) from None


def apple_notice(catalog: AppleSandbox, app_id: int, token: str,
                 now: datetime) -> tuple[str, str] | None:
    try:
        verifier = _verifier(catalog, app_id)
        notice = _verified(verifier, token, "notice")
        data = notice["data"]
        _app(data, app_id)
        if notice["version"] != "2.0" or _time(notice["signedDate"]) > now + timedelta(minutes=1):
            raise VerificationError(INVALID)
        if notice["notificationType"] == "TEST":
            return None
        tx = _verified(verifier, data["signedTransactionInfo"], "transaction")
        if tx["subscriptionGroupIdentifier"] != catalog.group:
            raise VerificationError(INVALID)
        return reference("apple", tx["originalTransactionId"]), str(UUID(notice["notificationUUID"]))
    except BAD_DATA:
        raise VerificationError("Unverified Apple notification") from None


def play_notice(push: dict[str, Any], authorization: str, keys: bytes, email: str,
                subscription: str) -> tuple[str, str] | None:
    """Check the Google-signed Pub/Sub push before reading an RTDN purchase token."""
    try:
        scheme, token = authorization.split(" ")
        if scheme != "Bearer" or len(token) > 8192 or push["subscription"] != subscription:
            raise VerificationError(INVALID)
        header = jwt.get_unverified_header(token)
        key = load_jwks(keys.decode("utf-8"))[header["kid"]]
        if header["alg"] != "RS256" or key.algorithm_name != "RS256":
            raise VerificationError(INVALID)
        claims = jwt.decode(token, key.key, algorithms=["RS256"], issuer="https://accounts.google.com",
                            audience=PLAY_AUDIENCE, options={"strict_aud": True, "require": [
                                "aud", "email", "email_verified", "exp", "iat", "iss", "sub"]})
        if claims["email_verified"] is not True or claims["email"] != email:
            raise VerificationError(INVALID)
        msg = push["message"]
        event = store_object(base64.b64decode(msg["data"], validate=True))
        message = msg["messageId"]
        if (not re.fullmatch(r"[0-9]{1,64}", message) or event["packageName"] != BUNDLE
                or event["version"] != "1.0"):
            raise VerificationError(INVALID)
        if "testNotification" in event:
            return None
        part = event.get("subscriptionNotification") or event["voidedPurchaseNotification"]
        return reference("play", part["purchaseToken"]), message
    except BAD_DATA:
        raise VerificationError("Unverified Play notification") from None
