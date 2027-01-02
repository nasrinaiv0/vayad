"""Store lifecycle fixtures never contact the app stores or a live database."""

import base64
import json
from datetime import UTC, datetime, timedelta
from typing import Any
from unittest.mock import Mock
from uuid import UUID

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa

from services.api import store_lifecycle as live
from services.api.apple_billing import BUNDLE, AppleSandbox
from services.api.play_billing import PlaySandbox
from services.api.store_billing import VerificationError
from services.api.tests.test_apple_billing import MS, NOW, OWNER, chain

PLAY = PlaySandbox("premium", "monthly", "yearly")
TOKEN = "fixture_order.678"
ACCOUNT = "a" * 64
APPLE_ID = 123456
APP_ACCOUNT = str(UUID(int=5150))
STORE_KEY = bytes(range(32))
SEAL_KEY = bytes(range(32, 64))


def test_test_and_production_bindings_cannot_mix() -> None:
    from services.api.store_billing import account_binding

    box = live.Vault(STORE_KEY, SEAL_KEY)
    assert box.account("apple", OWNER.subject) != str(account_binding(OWNER, STORE_KEY).apple)
    assert box.account("play", OWNER.subject) != account_binding(OWNER, STORE_KEY).play
    assert box.account("apple", OWNER.subject) == str(UUID(box.account("apple", OWNER.subject)))
    with pytest.raises(VerificationError):
        live.Vault(STORE_KEY, STORE_KEY)
    ref = box.fingerprint("play", TOKEN)
    envelope = box.seal("play", TOKEN)
    assert envelope != box.seal("play", TOKEN) and TOKEN.encode() not in envelope
    assert box.open("play", ref, envelope) == TOKEN
    for platform, tag, value in (
        ("apple", ref, envelope),
        ("play", bytes(32), envelope),
        ("play", ref, envelope[:-1]),
    ):
        with pytest.raises(VerificationError):
            box.open(platform, tag, value)  # type: ignore[arg-type]


def google_data() -> dict[str, Any]:
    return {
        "kind": "androidpublisher#subscriptionPurchaseV2",
        "subscriptionState": "SUBSCRIPTION_STATE_ACTIVE",
        "acknowledgementState": "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED",
        "externalAccountIdentifiers": {"obfuscatedExternalAccountId": ACCOUNT},
        "startTime": "2026-12-26T00:00:00Z",
        "lineItems": [
            {
                "productId": "premium",
                "latestSuccessfulOrderId": "GPA.1",
                "offerDetails": {"basePlanId": "monthly"},
                "autoRenewingPlan": {"autoRenewEnabled": True},
                "expiryTime": "2027-01-26T00:00:00Z",
            }
        ],
    }


@pytest.mark.parametrize(
    ("state", "renews", "active"),
    [
        ("ACTIVE", True, True),
        ("IN_GRACE_PERIOD", True, True),
        ("CANCELED", False, True),
        ("ON_HOLD", True, False),
        ("EXPIRED", False, False),
        ("PAUSED", True, False),
    ],
)
def test_google_uses_current_store_period(state: str, renews: bool, active: bool) -> None:
    data = google_data()
    data["subscriptionState"] = "SUBSCRIPTION_STATE_" + state
    data["lineItems"][0]["autoRenewingPlan"]["autoRenewEnabled"] = renews
    observed = live.play_status(PLAY, TOKEN, data, NOW)
    assert observed.active is active and not observed.ack
    assert observed.account == ACCOUNT and observed.plan == "monthly"
    assert not live.play_status(PLAY, TOKEN, data, observed.end).active


def test_google_replacement_needs_acknowledgement() -> None:
    data = google_data()
    data["linkedPurchaseToken"] = "earlier-token"
    data["lineItems"][0]["offerDetails"]["basePlanId"] = "yearly"
    data["acknowledgementState"] = "ACKNOWLEDGEMENT_STATE_PENDING"
    current = live.play_status(PLAY, TOKEN, data, NOW)
    assert current.active and current.ack and current.plan == "annual"
    assert current.linked == "earlier-token" and "earlier-token" not in repr(current)


@pytest.mark.parametrize(
    "change",
    [
        {"testPurchase": {}},
        {"testPurchase": None},
        {"lineItems": []},
        {"linkedPurchaseToken": TOKEN},
        {"lineItems": google_data()["lineItems"] * 2},
        {"subscriptionState": "ACTIVE"},
        {"externalAccountIdentifiers": {}},
        {"acknowledgementState": "unknown"},
    ],
)
def test_google_rejects_ineligible_or_ambiguous_orders(change: dict[str, Any]) -> None:
    with pytest.raises(VerificationError):
        live.play_status(PLAY, TOKEN, google_data() | change, NOW)


def apple_data() -> tuple[AppleSandbox, dict[str, Any], dict[str, Any]]:
    key, headers, root = chain(when=datetime.now(UTC))
    catalog = AppleSandbox("app.m", "app.y", "23", root)
    tx = {
        "bundleId": BUNDLE,
        "environment": "Production",
        "originalTransactionId": "123",
        "transactionId": "456",
        "subscriptionGroupIdentifier": "23",
        "appAccountToken": APP_ACCOUNT,
        "type": "Auto-Renewable Subscription",
        "productId": "app.m",
        "inAppOwnershipType": "PURCHASED",
        "purchaseDate": MS - 86400000,
        "expiresDate": MS + 86400000,
        "signedDate": MS,
    }
    renewal = {
        "environment": "Production",
        "originalTransactionId": "123",
        "productId": "app.m",
        "autoRenewStatus": 1,
        "signedDate": MS,
    }
    status = {"originalTransactionId": "123", "status": 1}
    result = {
        "bundleId": BUNDLE,
        "environment": "Production",
        "appAppleId": APPLE_ID,
        "data": [{"subscriptionGroupIdentifier": "23", "lastTransactions": [status]}],
    }
    return (
        catalog,
        result,
        {"tx": tx, "renewal": renewal, "status": status, "key": key, "headers": headers},
    )


def sign(parts: dict[str, Any], data: dict[str, Any]) -> str:
    return jwt.encode(data, parts["key"], algorithm="ES256", headers={"x5c": parts["headers"]})


def inspect_apple(
    catalog: AppleSandbox, status: dict[str, Any], parts: dict[str, Any]
) -> live.Observation:
    parts["status"]["signedTransactionInfo"] = sign(parts, parts["tx"])
    parts["status"]["signedRenewalInfo"] = sign(parts, parts["renewal"])
    return live.apple_status(catalog, APPLE_ID, "123", "456", status, NOW)


@pytest.fixture
def trust_fixture(monkeypatch: pytest.MonkeyPatch) -> Mock:
    from appstoreserverlibrary.signed_data_verifier import _ChainVerifier

    status = Mock(return_value=None)
    # Keep certificate purpose, chain, signature, application and environment validation.
    monkeypatch.setattr(_ChainVerifier, "check_ocsp_status", status)
    return status


def test_apple_renewal_and_cancellation(trust_fixture: Mock) -> None:
    catalog, response, parts = apple_data()
    current = inspect_apple(catalog, response, parts)
    assert current.active and current.plan == "monthly" and current.account == APP_ACCOUNT
    assert trust_fixture.call_count >= 2
    parts["renewal"]["autoRenewStatus"] = 0
    current = inspect_apple(catalog, response, parts)
    assert current.state == "CANCELED" and current.active
    parts["tx"]["revocationDate"] = MS
    assert not inspect_apple(catalog, response, parts).active
    parts["tx"].pop("revocationDate")
    parts["renewal"].update(autoRenewStatus=1, gracePeriodExpiresDate=MS + 3600000)
    parts["tx"]["expiresDate"] = MS - 12000
    parts["status"]["status"] = 4
    current = inspect_apple(catalog, response, parts)
    assert current.active and current.end == NOW + timedelta(hours=1)
    for number in (2, 3, 5):
        parts["status"]["status"] = number
        assert not inspect_apple(catalog, response, parts).active


@pytest.mark.parametrize(
    "target,change",
    [
        ("tx", {"environment": "Sandbox"}),
        ("tx", {"originalTransactionId": "333"}),
        ("tx", {"transactionId": "123"}),
        ("tx", {"appAccountToken": "bad"}),
        ("tx", {"bundleId": "other"}),
        ("tx", {"inAppOwnershipType": "FAMILY_SHARED"}),
        ("renewal", {"environment": "Sandbox"}),
        ("renewal", {"productId": "other"}),
        ("status", {"status": True}),
        ("top", {"appAppleId": 111}),
    ],
)
def test_apple_rejects_mismatch(trust_fixture: Mock, target: str, change: dict[str, Any]) -> None:
    catalog, response, parts = apple_data()
    (response if target == "top" else parts[target]).update(change)
    with pytest.raises(VerificationError):
        inspect_apple(catalog, response, parts)


def test_signed_apple_notice_is_only_a_pointer(trust_fixture: Mock) -> None:
    catalog, _, parts = apple_data()
    data = {
        "bundleId": BUNDLE,
        "appAppleId": APPLE_ID,
        "environment": "Production",
        "signedTransactionInfo": sign(parts, parts["tx"]),
    }
    notice = {
        "notificationType": "DID_RENEW",
        "notificationUUID": APP_ACCOUNT,
        "data": data,
        "signedDate": MS,
        "version": "2.0",
    }
    signed = sign(parts, notice)
    assert live.apple_notice(catalog, APPLE_ID, signed, NOW) == ("123", APP_ACCOUNT)
    for invalid in [signed + "ab", sign(parts, notice | {"data": data | {"appAppleId": 9}})]:
        with pytest.raises(VerificationError):
            live.apple_notice(catalog, APPLE_ID, invalid, NOW)


def test_authenticated_pubsub_push_verify_origin_and_subscription() -> None:
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    pub = jwt.algorithms.RSAAlgorithm.to_jwk(key.public_key(), as_dict=True)
    keys = json.dumps({"keys": [pub | {"kid": "fixed", "alg": "RS256"}]}).encode()
    subscription = "projects/example/subscriptions/updates"
    issuer = "https://accounts.google.com"
    now = int(datetime.now(UTC).timestamp())
    email = "send@project.iam.gserviceaccount.com"
    claims = {
        "iss": issuer,
        "sub": "12345",
        "email": email,
        "email_verified": True,
        "aud": live.PLAY_AUDIENCE,
        "exp": now + 800,
        "iat": now - 10,
    }
    event = {
        "version": "1.0",
        "packageName": BUNDLE,
        "eventTimeMillis": str(now * 1000),
        "subscriptionNotification": {"purchaseToken": TOKEN, "notificationType": 3},
    }

    def push(obj: dict[str, Any]) -> dict[str, Any]:
        return {
            "subscription": subscription,
            "message": {
                "messageId": "77",
                "data": base64.b64encode(json.dumps(obj).encode()).decode(),
            },
        }

    def auth(body: dict[str, Any]) -> str:
        return "Bearer " + jwt.encode(body, key, algorithm="RS256", headers={"kid": "fixed"})

    assert live.play_notice(push(event), auth(claims), keys, email, subscription) == (TOKEN, "77")
    for patch in (
        {"email": "other"},
        {"email_verified": False},
        {"aud": "other"},
        {"iss": "https://elsewhere.example"},
        {"exp": now - 1},
    ):
        with pytest.raises(VerificationError):
            live.play_notice(push(event), auth(claims | patch), keys, email, subscription)
    with pytest.raises(VerificationError):
        live.play_notice(
            push(event | {"packageName": "another"}), auth(claims), keys, email, subscription
        )
    with pytest.raises(VerificationError):
        live.play_notice(push(event), auth(claims), keys, email, subscription + "1")
