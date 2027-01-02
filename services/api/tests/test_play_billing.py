import json
from datetime import UTC, datetime
from typing import Any
from unittest.mock import MagicMock

import pytest

from services.api import provider_http
from services.api.play_billing import PlaySandbox, VerificationError

NOW = datetime(2026, 12, 19, tzinfo=UTC)
ACCOUNT = "a" * 64
PURCHASE = "fixture.purchase-token"
AUTH = "fixture-oauth"


@pytest.fixture
def transport(monkeypatch: pytest.MonkeyPatch) -> MagicMock:
    monkeypatch.setenv("VERCEL_ENV", "development")
    monkeypatch.delenv("VERCEL", raising=False)
    monkeypatch.delenv("VERCEL_TARGET_ENV", raising=False)
    factory = MagicMock()
    monkeypatch.setattr(provider_http, "HTTPSConnection", factory)
    return factory


@pytest.fixture
def purchase() -> dict[str, Any]:
    return {
        "kind": "androidpublisher#subscriptionPurchaseV2",
        "testPurchase": {},
        "startTime": "2026-12-18T17:35:11.123456789Z",
        "subscriptionState": "SUBSCRIPTION_STATE_ACTIVE",
        "acknowledgementState": "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED",
        "externalAccountIdentifiers": {"obfuscatedExternalAccountId": ACCOUNT},
        "lineItems": [{
            "productId": "fixture",
            "expiryTime": "2026-12-20T00:00:00Z",
            "latestSuccessfulOrderId": "test-order",
            "offerDetails": {"basePlanId": "fixture-month"},
            "autoRenewingPlan": {"autoRenewEnabled": True},
        }],
    }


def answer(transport: MagicMock, value: object, status: int = 200) -> None:
    response = transport.return_value.getresponse.return_value.__enter__.return_value
    response.status = status
    raw = value if isinstance(value, bytes) else json.dumps(value).encode()
    response.length = len(raw)
    response.read.return_value = raw


def verify() -> Any:
    return PlaySandbox("fixture", "fixture-month", "fixture-year").inspect(
        PURCHASE, access_token=AUTH, expected_account=ACCOUNT, now=NOW,
    )


@pytest.mark.parametrize(("state", "eligible"), [
    ("ACTIVE", True), ("IN_GRACE_PERIOD", True), ("CANCELED", True), ("ON_HOLD", False),
    ("EXPIRED", False), ("PENDING", False), ("PAUSED", False),
    ("PENDING_PURCHASE_CANCELED", False),
])
def test_verified_play_test_lifecycle(
    transport: MagicMock, purchase: dict[str, Any], state: str, eligible: bool,
) -> None:
    purchase["subscriptionState"] = "SUBSCRIPTION_STATE_" + state
    if state == "CANCELED":
        purchase["lineItems"][0]["autoRenewingPlan"]["autoRenewEnabled"] = False
    answer(transport, purchase)
    result = verify()
    assert result.test_access is eligible and result.plan == "monthly"
    assert transport.call_args.args == ("androidpublisher.googleapis.com",)
    method, path = transport.return_value.request.call_args.args
    assert method == "GET"
    assert path == ("/androidpublisher/v3/applications/com.nasrinai.vayad.debug/"
                    "purchases/subscriptionsv2/tokens/" + PURCHASE)
    assert ACCOUNT not in repr(result) and PURCHASE not in repr(result) and AUTH not in repr(result)


@pytest.mark.parametrize("field", [
    "testPurchase", "externalAccountIdentifiers", "subscriptionState",
    "acknowledgementState", "lineItems", "kind",
])
def test_missing_evidence_is_rejected(
    transport: MagicMock, purchase: dict[str, Any], field: str,
) -> None:
    del purchase[field]
    answer(transport, purchase)
    with pytest.raises(VerificationError):
        verify()


@pytest.mark.parametrize("case", [
    "different-account", "unknown-product", "unknown-plan", "multiple", "linked",
    "expired", "unacknowledged", "missing-order", "future", "invalid-date",
])
def test_cannot_claim_unverified_test_access(
    transport: MagicMock, purchase: dict[str, Any], case: str,
) -> None:
    line = purchase["lineItems"][0]
    if case == "different-account":
        purchase["externalAccountIdentifiers"]["obfuscatedExternalAccountId"] = "b" * 64
    elif case == "unknown-product":
        line["productId"] = "other"
    elif case == "unknown-plan":
        line["offerDetails"]["basePlanId"] = "different"
    elif case == "multiple":
        purchase["lineItems"].append(line)
    elif case == "linked":
        purchase["linkedPurchaseToken"] = "another-token"
    elif case == "expired":
        line["expiryTime"] = "2026-12-19T00:00:00Z"
    elif case == "unacknowledged":
        purchase["acknowledgementState"] = "ACKNOWLEDGEMENT_STATE_PENDING"
    elif case == "missing-order":
        del line["latestSuccessfulOrderId"]
    elif case == "future":
        purchase["startTime"] = "2026-12-19T12:00:00Z"
    else:
        line["expiryTime"] = "2026-12-20"
    answer(transport, purchase)
    try:
        result = verify()
    except VerificationError:
        return
    assert not result.test_access


def test_annual_and_lapsed_cancellation(transport: MagicMock, purchase: dict[str, Any]) -> None:
    line = purchase["lineItems"][0]
    line["offerDetails"]["basePlanId"] = "fixture-year"
    answer(transport, purchase)
    result = verify()
    assert result.plan == "annual" and result.test_access
    purchase["subscriptionState"] = "SUBSCRIPTION_STATE_CANCELED"
    line["expiryTime"] = NOW.isoformat().replace("+00:00", "Z")
    line["autoRenewingPlan"]["autoRenewEnabled"] = False
    answer(transport, purchase)
    assert not verify().test_access


@pytest.mark.parametrize("status", [301, 401, 404, 429, 503])
def test_provider_errors_do_not_leak_or_follow(transport: MagicMock, status: int) -> None:
    answer(transport, {"sensitive": PURCHASE}, status)
    with pytest.raises(VerificationError) as error:
        verify()
    assert PURCHASE not in str(error.value)
    assert transport.return_value.request.call_count == 1


def test_unsafe_path_and_production_never_connect(
    transport: MagicMock, monkeypatch: pytest.MonkeyPatch,
) -> None:
    client = PlaySandbox("fixture", "fixture-month", "fixture-year")
    for token in ("..", "foo?x", "foo/bar", "foo\r\n", "x" * 4097):
        with pytest.raises(VerificationError):
            client.inspect(token, access_token=AUTH, expected_account=ACCOUNT, now=NOW)
    monkeypatch.setenv("VERCEL_ENV", "production")
    with pytest.raises(VerificationError):
        verify()
    transport.assert_not_called()


@pytest.mark.parametrize("case", [
    "duplicate-field", "oversized", "nonfinite", "unknown-state", "prepaid", "wrong-marker",
    "invalid-renewal", "backwards-time", "nonascii-account",
])
def test_malformed_evidence_fails_closed(
    transport: MagicMock, purchase: dict[str, Any], case: str,
) -> None:
    if case == "duplicate-field":
        answer(transport, b'{"testPurchase":null,' + json.dumps(purchase).encode()[1:])
    elif case == "oversized":
        answer(transport, json.dumps(purchase).encode() + b" " * 65536)
    elif case == "nonfinite":
        answer(transport, b'{"extra":NaN,' + json.dumps(purchase).encode()[1:])
    else:
        if case == "unknown-state":
            purchase["subscriptionState"] = "SUBSCRIPTION_STATE_TEST"
        elif case == "prepaid":
            purchase["lineItems"][0]["prepaidPlan"] = {}
        elif case == "wrong-marker":
            purchase["testPurchase"] = True
        elif case == "invalid-renewal":
            purchase["lineItems"][0]["autoRenewingPlan"]["autoRenewEnabled"] = "true"
        elif case == "backwards-time":
            purchase["startTime"] = "2026-12-21T01:00:00Z"
        else:
            purchase["externalAccountIdentifiers"]["obfuscatedExternalAccountId"] = "ø" * 64
        answer(transport, purchase)
    with pytest.raises(VerificationError, match="could not be verified"):
        verify()


def test_catalog_and_request_validation(transport: MagicMock) -> None:
    with pytest.raises(VerificationError):
        PlaySandbox("fixture", "month", "month")
    client = PlaySandbox("fixture", "month", "year")
    for auth, account, now in (
        ("bad\r\n", ACCOUNT, NOW), (AUTH, "", NOW), (AUTH, ACCOUNT, NOW.replace(tzinfo=None)),
    ):
        with pytest.raises(VerificationError):
            client.inspect(PURCHASE, access_token=auth, expected_account=account, now=now)
    transport.assert_not_called()


@pytest.mark.parametrize("environment,hosted,target", [
    (None, False, None), (None, True, None), ("", False, None), ("preview", False, None),
    ("production", False, None), ("development", True, None), ("development", False, "production"),
])
def test_publisher_requires_explicit_local_development(
    transport: MagicMock, monkeypatch: pytest.MonkeyPatch, environment: str | None, hosted: bool, target: str | None,
) -> None:
    if environment is None:
        monkeypatch.delenv("VERCEL_ENV")
    else:
        monkeypatch.setenv("VERCEL_ENV", environment)
    if hosted:
        monkeypatch.setenv("VERCEL", "1")
    if target:
        monkeypatch.setenv("VERCEL_TARGET_ENV", target)
    with pytest.raises(VerificationError):
        verify()
    with pytest.raises(provider_http.ProviderTransportError):
        provider_http.ProviderHttpTransport().play_test_purchase(PURCHASE, access_token=AUTH)
    transport.assert_not_called()


@pytest.mark.parametrize("offset,expected_start,expected_expiry", [
    ("000000000", True, False), ("000000001", False, True), ("000000999", False, True),
])
def test_submicrosecond_purchase_boundaries(
    transport: MagicMock, purchase: dict[str, Any], offset: str, expected_start: bool, expected_expiry: bool,
) -> None:
    instant = f"2026-12-19T00:00:00.{offset}Z"
    answer(transport, {**purchase, "startTime": instant})
    assert verify().test_access is expected_start
    purchase["lineItems"][0]["expiryTime"] = instant
    answer(transport, purchase)
    assert verify().test_access is expected_expiry


def test_restore_rechecks_owner_renewal_and_loss_of_access(
    transport: MagicMock, purchase: dict[str, Any],
) -> None:
    from services.api.auth import VerifiedPrincipal
    from services.api.store_billing import sandbox_account

    catalog = PlaySandbox("fixture", "fixture-month", "fixture-year")
    owner = VerifiedPrincipal("00000000-0000-4000-8000-000000000001", "personal", False)
    other = VerifiedPrincipal("00000000-0000-4000-8000-000000000002", "personal", True)
    secret = bytes(range(32))
    binding = sandbox_account(owner, secret)
    assert binding != sandbox_account(other, secret)
    assert binding != sandbox_account(owner, secret[::-1])
    assert owner.subject not in repr(binding) and binding.play not in repr(binding)
    purchase["externalAccountIdentifiers"]["obfuscatedExternalAccountId"] = binding.play

    def restore(identity: VerifiedPrincipal = owner) -> Any:
        return catalog.restore(PURCHASE, access_token=AUTH, identity=identity,
                               binding_key=secret, now=NOW)

    answer(transport, purchase)
    assert restore().test_access and not owner.premium
    with pytest.raises(VerificationError):
        restore(other)
    purchase["lineItems"][0].update(expiryTime="2027-01-20T00:00:00Z",
                                    latestSuccessfulOrderId="next-order")
    answer(transport, purchase)
    assert restore().expires_at == datetime(2027, 1, 20, tzinfo=UTC)
    purchase["subscriptionState"] = "SUBSCRIPTION_STATE_EXPIRED"
    answer(transport, purchase)
    assert not restore().test_access
    answer(transport, {}, 503)
    with pytest.raises(VerificationError):
        restore()
    assert transport.return_value.request.call_count == 5


@pytest.mark.parametrize("field", ["deferredItemReplacement", "deferredItemRemoval", "itemReplacement"])
def test_unresolved_play_transitions_fail_closed(
    transport: MagicMock, purchase: dict[str, Any], field: str,
) -> None:
    purchase["lineItems"][0][field] = {}
    answer(transport, purchase)
    with pytest.raises(VerificationError):
        verify()
