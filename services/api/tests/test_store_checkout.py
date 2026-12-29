"""Signed-in store testing. Only generated keys, synthetic accounts and fake HTTPS."""
import base64
import json
from copy import deepcopy
from datetime import UTC, datetime, timedelta
from typing import Any
from unittest.mock import Mock
from urllib.parse import parse_qs

import jwt
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec, rsa
from fastapi.testclient import TestClient
from starlette.datastructures import State

from services.api import auth, provider_http
from services.api.main import app
from services.api.tests.test_apple_billing import NOW, chain
from services.api.tests.test_domain_security import USER_ID, WORKSPACE_ID, _keys, token

CATALOG = "/api/v1/store/catalog"
VERIFY = "/api/v1/store/verify"
GOOGLE = "https://oauth2.googleapis.com/token"
PUBLISHER = ("https://androidpublisher.googleapis.com/androidpublisher/v3/applications/"
             "com.nasrinai.vayad/purchases/")
APPLE = "https://api.storekit-sandbox.apple.com/inApps/v1/subscriptions/123"
OTHER = "00000000-0000-4000-8000-000000000001"
APP = {"store": "apple", "original_id": "123", "transaction_id": "456"}
PLAY = {"store": "play", "purchase_token": "fixture.token-123"}
ISSUER = "00000000-0000-4000-8000-000000000003"
ACCOUNT = "checkout@fixture.iam.gserviceaccount.com"
SIGNING = ec.generate_private_key(ec.SECP256R1())
SERVICE = rsa.generate_private_key(public_exponent=65537, key_size=2048)
KEY = base64.b64encode(bytes(range(32))).decode()
Http = tuple[TestClient, Mock, Mock]


def pem(key: ec.EllipticCurvePrivateKey | rsa.RSAPrivateKey) -> str:
    return key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                             serialization.NoEncryption()).decode()


@pytest.fixture
def api(monkeypatch: pytest.MonkeyPatch) -> Http:
    private, config = _keys()
    resolver = Mock(spec=auth.MembershipResolver)
    resolver.resolve.return_value = auth.Membership("owner", False)
    monkeypatch.setattr(app, "state", State({"jwt_config": config, "membership_resolver": resolver}))
    mock = Mock()
    monkeypatch.setattr(provider_http, "_exchange", mock)
    for name, value in {
        "VERCEL": "1", "VERCEL_ENV": "production", "VERCEL_TARGET_ENV": "production",
        "VAYAD_STORE_TEST_KEY": KEY,
        "VAYAD_APPLE_TEST_USERS": USER_ID, "VAYAD_PLAY_TEST_USERS": USER_ID,
        "VAYAD_APPLE_TEST_CHECKOUT": "1", "VAYAD_PLAY_TEST_CHECKOUT": "1",
        "VAYAD_STORE_APPLE_ISSUER_ID": ISSUER, "VAYAD_STORE_APPLE_KEY_ID": "TEST123456",
        "VAYAD_STORE_APPLE_PRIVATE_KEY": pem(SIGNING).replace("\n", "\\n"),
        "VAYAD_STORE_APPLE_ROOT_DER": base64.b64encode(chain()[2]).decode(),
        "VAYAD_STORE_APPLE_GROUP": "23", "VAYAD_STORE_PLAY_EMAIL": ACCOUNT,
        "VAYAD_STORE_PLAY_PRIVATE_KEY": pem(SERVICE),
    }.items():
        monkeypatch.setenv(name, value)
    return TestClient(app, base_url="https://localhost", headers={
        "Authorization": "Bearer " + token(private), "X-Vayad-Workspace": "personal",
    }), resolver, mock


@pytest.mark.parametrize("store", ["apple", "play"])
def test_personal_signed_in_session_required(api: Http, store: str) -> None:
    client, resolver, network = api
    for path, body in [(CATALOG, {"store": store}), (VERIFY, APP if store == "apple" else PLAY)]:
        assert client.post(path, json=body, headers={"Authorization": ""}).status_code == 401
        assert client.post(path, json=body, headers={"X-Vayad-Workspace": WORKSPACE_ID}).status_code == 403
        resolver.resolve.return_value = auth.Membership("owner", False, suspended=True)
        assert client.post(path, json=body).status_code == 423
        resolver.resolve.return_value = auth.Membership("owner", False)
    network.assert_not_called()


@pytest.mark.parametrize("env,value", [
    ("VAYAD_PLAY_TEST_USERS", ""), ("VAYAD_PLAY_TEST_USERS", OTHER),
    ("VAYAD_PLAY_TEST_USERS", "*"), ("VAYAD_PLAY_TEST_USERS", USER_ID + ",*"),
    ("VAYAD_PLAY_TEST_CHECKOUT", "true"), ("VAYAD_STORE_PLAY_PRIVATE_KEY", "bad"),
    ("VAYAD_STORE_PLAY_EMAIL", "bad\r\n"), ("VAYAD_STORE_TEST_KEY", "short"),
    ("VAYAD_STORE_PLAY_PRODUCT", "../../bad"), ("VAYAD_STORE_PLAY_MONTHLY", "annual"),
    ("VERCEL_ENV", "preview"), ("VERCEL_TARGET_ENV", "preview"),
    ("VAYAD_APPLE_TEST_USERS", OTHER), ("VAYAD_APPLE_TEST_CHECKOUT", ""),
    ("VAYAD_STORE_APPLE_PRIVATE_KEY", pem(SERVICE)), ("VAYAD_STORE_APPLE_GROUP", ""),
    ("VAYAD_STORE_APPLE_ROOT_DER", "bad"), ("VAYAD_STORE_APPLE_ISSUER_ID", "bad"),
    ("VAYAD_STORE_APPLE_KEY_ID", "bad"), ("VAYAD_STORE_APPLE_ANNUAL", "../bad"),
])
def test_fail_closed(api: Http, monkeypatch: pytest.MonkeyPatch, env: str, value: str) -> None:
    client, _, network = api
    monkeypatch.setenv(env, value)
    body = APP if "APPLE" in env else PLAY
    assert client.post(CATALOG, json={"store": body["store"]}).json() == {"mode": "off"}
    assert client.post(VERIFY, json=body).status_code == 403
    network.assert_not_called()


def test_configuration_only_returns_public_ids_and_stable_bindings(api: Http) -> None:
    client, _, network = api
    apple, play = [client.post(CATALOG, json={"store": s}) for s in ("apple", "play")]
    assert apple.headers["cache-control"] == "no-store"
    apple_id, play_id = apple.json()["account"], play.json()["account"]
    assert len(apple_id) == 36 and len(play_id) == 64
    assert apple.json() == {
        "mode": "test", "store": "apple", "account": apple_id, "group": "23",
        "monthly": "com.nasrinai.vayad.premium.monthly",
        "annual": "com.nasrinai.vayad.premium.annual",
    }
    assert play.json() == {
        "mode": "test", "store": "play", "account": play_id, "product": "vayad_premium",
        "monthly": "monthly", "annual": "annual",
    }
    assert client.post(CATALOG, json={"store": "play"}).json() == play.json()
    for value in (USER_ID, KEY, ACCOUNT, ISSUER):
        assert value not in apple.text + play.text
    network.assert_not_called()


@pytest.mark.parametrize("body", [
    {**PLAY, "purchase_token": ".."}, {**PLAY, "purchase_token": "a/b"},
    {**PLAY, "purchase_token": "a" * 4097}, {**PLAY, "account": USER_ID},
    {**APP, "transaction_id": 123}, {**APP, "original_id": "12?redirect"},
    {**APP, "active": True}, {**APP, "store": "other"}, {**PLAY, "purchase_token": "bad\n"},
])
def test_lookup_keys_only(api: Http, body: dict[str, object]) -> None:
    client, _, network = api
    assert client.post(VERIFY, json=body).status_code == 422
    network.assert_not_called()


def response(value: object, status: int = 200) -> tuple[int, dict[str, str], bytes]:
    return status, {}, json.dumps(value).encode()


OAUTH = response({"access_token": "fixture-access", "token_type": "Bearer"})


def play_order(client: TestClient) -> dict[str, Any]:
    account = client.post(CATALOG, json={"store": "play"}).json()["account"]
    return {
        "kind": "androidpublisher#subscriptionPurchaseV2", "testPurchase": {},
        "startTime": (datetime.now(UTC) - timedelta(minutes=1)).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "subscriptionState": "SUBSCRIPTION_STATE_ACTIVE",
        "acknowledgementState": "ACKNOWLEDGEMENT_STATE_PENDING",
        "externalAccountIdentifiers": {"obfuscatedExternalAccountId": account},
        "lineItems": [{
            "productId": "vayad_premium",
            "expiryTime": (datetime.now(UTC) + timedelta(minutes=5)).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "latestSuccessfulOrderId": "test-order", "offerDetails": {"basePlanId": "annual"},
            "autoRenewingPlan": {"autoRenewEnabled": True},
        }],
    }


def test_play_verify_then_acknowledge_and_recheck(api: Http, caplog: pytest.LogCaptureFixture) -> None:
    client, _, network = api
    purchase = play_order(client)
    final = dict(purchase, acknowledgementState="ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED")
    network.side_effect = [OAUTH, response(purchase), (204, {}, b""), response(final),
                           OAUTH, response(final)]
    for _ in range(2):
        answer = client.post(VERIFY, json=PLAY)
        assert answer.status_code == 200
        assert answer.json() == {
            "mode": "test", "plan": "annual", "active": True, "state": "SUBSCRIPTION_STATE_ACTIVE",
            "expires_at": final["lineItems"][0]["expiryTime"],
        }
        assert PLAY["purchase_token"] not in answer.text + caplog.text
        assert "fixture-access" not in answer.text + caplog.text
    lookup = PUBLISHER + "subscriptionsv2/tokens/" + PLAY["purchase_token"]
    ack = PUBLISHER + "subscriptions/vayad_premium/tokens/" + PLAY["purchase_token"] + ":acknowledge"
    assert [call.args[:2] for call in network.call_args_list] == [
        ("POST", GOOGLE), ("GET", lookup), ("POST", ack), ("GET", lookup),
        ("POST", GOOGLE), ("GET", lookup),
    ]
    assertion = parse_qs(network.call_args_list[0].args[3].decode())["assertion"][0]
    claims = jwt.decode(assertion, SERVICE.public_key(), algorithms=["RS256"], audience=GOOGLE)
    assert claims["iss"] == ACCOUNT and claims["scope"] == "https://www.googleapis.com/auth/androidpublisher"
    assert network.call_args_list[2].args[2]["Authorization"] == "Bearer fixture-access"
    assert network.call_args_list[2].args[3] == b"{}"


@pytest.mark.parametrize("case", ["live", "account", "token", "order", "offer", "canceled", "pending",
                                  "grace", "expired", "unknown", "other_product", "redirect", "no-auth"])
def test_play_no_unsafe_acknowledgment(api: Http, case: str) -> None:
    client, _, network = api
    order = play_order(client)
    line = order["lineItems"][0]
    if case == "live":
        del order["testPurchase"]
    elif case == "account":
        order["externalAccountIdentifiers"]["obfuscatedExternalAccountId"] = "0" * 64
    elif case == "token":
        order["linkedPurchaseToken"] = "other"
    elif case == "order":
        del line["latestSuccessfulOrderId"]
    elif case == "offer":
        line["offerDetails"]["offerId"] = "special"
    elif case in ("canceled", "pending", "grace", "expired"):
        order["subscriptionState"] = "SUBSCRIPTION_STATE_" + (
            "IN_GRACE_PERIOD" if case == "grace" else case.upper())
    elif case == "unknown":
        order["acknowledgementState"] = "UNKNOWN"
    elif case == "other_product":
        line["productId"] = "not_bought"
    network.side_effect = [
        response({"access_token": "bad\r\n", "token_type": "Bearer"}) if case == "no-auth" else OAUTH,
        response(order, 302 if case == "redirect" else 200),
    ]
    result = client.post(VERIFY, json=PLAY)
    assert result.status_code == 503 or (result.status_code == 200 and result.json()["active"] is False)
    assert network.call_count == (1 if case == "no-auth" else 2)


def test_play_incomplete_ack_can_retry_without_another_purchase(api: Http) -> None:
    client, _, network = api
    order = play_order(client)
    acknowledged = dict(order, acknowledgementState="ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED")
    network.side_effect = [OAUTH, response(order), response({"error": "confidential"}, 503),
                           OAUTH, response(order), (204, {}, b""), response(order),
                           OAUTH, response(acknowledged)]
    for _ in range(2):
        answer = client.post(VERIFY, json=PLAY)
        assert answer.status_code == 503 and "confidential" not in answer.text
    assert client.post(VERIFY, json=PLAY).json()["active"] is True


def test_play_restore_after_loss_of_access(api: Http) -> None:
    client, _, network = api
    active = dict(play_order(client), acknowledgementState="ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED")
    expired = deepcopy(active)
    expired["subscriptionState"] = "SUBSCRIPTION_STATE_EXPIRED"
    network.side_effect = [OAUTH, response(active), OAUTH, response(expired)]
    assert client.post(VERIFY, json=PLAY).json()["active"] is True
    assert client.post(VERIFY, json=PLAY).json()["active"] is False
    assert network.call_count == 4


@pytest.mark.parametrize("case", ["valid", "production", "transaction", "account", "revoked", "redirect"])
def test_testflight_signature_and_current_transaction(
    api: Http, monkeypatch: pytest.MonkeyPatch, case: str,
) -> None:
    from services.api import store_checkout

    client, _, network = api
    clock = Mock()
    clock.now.return_value = NOW
    monkeypatch.setattr(store_checkout, "datetime", clock)
    key, headers, root = chain()
    monkeypatch.setenv("VAYAD_STORE_APPLE_ROOT_DER", base64.b64encode(root).decode())
    account = client.post(CATALOG, json={"store": "apple"}).json()["account"]
    ms = int(NOW.timestamp() * 1000)
    transaction = {
        "environment": "Production" if case == "production" else "Sandbox",
        "bundleId": "com.nasrinai.vayad", "type": "Auto-Renewable Subscription",
        "inAppOwnershipType": "PURCHASED", "appAccountToken": OTHER if case == "account" else account,
        "subscriptionGroupIdentifier": "23", "productId": "com.nasrinai.vayad.premium.monthly",
        "originalTransactionId": "123", "transactionId": "345" if case == "transaction" else "456",
        "purchaseDate": ms - 30000, "signedDate": ms, "expiresDate": ms + 60000,
    }
    if case == "revoked":
        transaction["revocationDate"] = ms
    signed = jwt.encode(transaction, key, algorithm="ES256", headers={"x5c": headers})
    last = {"originalTransactionId": "123", "status": 1, "signedTransactionInfo": signed}
    network.return_value = response({
        "environment": "Sandbox", "bundleId": "com.nasrinai.vayad",
        "data": [{"subscriptionGroupIdentifier": "23", "lastTransactions": [last]}],
    }, 302 if case == "redirect" else 200)
    reply = client.post(VERIFY, json=APP)
    if case in {"valid", "revoked"}:
        assert reply.status_code == 200
        assert reply.json()["active"] is (case == "valid")
        assert reply.json()["mode"] == "test" and reply.json()["plan"] == "monthly"
    else:
        assert reply.status_code == 503
    assert network.call_count == 1 and network.call_args.args[0:2] == ("GET", APPLE)
    bearer = network.call_args.args[2]["Authorization"].removeprefix("Bearer ")
    claims = jwt.decode(bearer, SIGNING.public_key(), algorithms=["ES256"], audience="appstoreconnect-v1",
                        options={"verify_exp": False, "verify_iat": False})
    assert jwt.get_unverified_header(bearer)["kid"] == "TEST123456"
    assert claims["bid"] == transaction["bundleId"] and claims["iss"] == ISSUER
    assert claims["exp"] - claims["iat"] == 300
    assert account not in reply.text and bearer not in reply.text
