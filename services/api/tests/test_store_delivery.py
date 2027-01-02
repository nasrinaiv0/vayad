"""Live-mode routes with synthetic identities, ephemeral signing keys and fake stores only."""
import base64
import json
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Literal
from unittest.mock import Mock

import jwt
import psycopg
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa

from services.api import auth
from services.api import store_delivery as delivery
from services.api.store_lifecycle import PLAY_AUDIENCE, Vault
from services.api.tests import test_store_checkout, test_store_lifecycle
from services.api.tests.test_domain_security import USER_ID
from services.api.tests.test_store_checkout import (
    APP,
    CATALOG,
    GOOGLE,
    KEY,
    OAUTH,
    PLAY,
    PUBLISHER,
    VERIFY,
    Http,
    play_order,
    response,
)
from services.api.tests.test_store_lifecycle import (
    APPLE_ID,
    apple_data,
    sign,
)

api = test_store_checkout.api
trust_fixture = test_store_lifecycle.trust_fixture

PUSH = "/api/v1/store/notifications/"
POLL = "/api/v1/store/internal/reconcile"
SECRET = "v" * 33
BOX = Vault(bytes(range(32, 64)), bytes(range(64, 96)))
PUSH_EMAIL = "updates@fixture.iam.gserviceaccount.com"
SUBSCRIPTION = "projects/example-fixture/subscriptions/subscription-status"
ACTIVE = PLAY | {"mode": "live"}


@pytest.fixture
def ledger(api: Http, monkeypatch: pytest.MonkeyPatch) -> Mock:
    env = {
        "CRON_SECRET": SECRET,
        "VAYAD_STORE_DATABASE_URL": "postgresql://vayad_store_login@postgres.example.test/postgres",
        "VAYAD_STORE_BINDING_KEY": base64.b64encode(BOX.binding).decode(),
        "VAYAD_STORE_ENCRYPTION_KEY": base64.b64encode(BOX.cipher).decode(),
        "VAYAD_STORE_APPLE_APP_ID": str(APPLE_ID),
        "VAYAD_STORE_PLAY_PUSH_EMAIL": PUSH_EMAIL,
        "VAYAD_STORE_PLAY_SUBSCRIPTION": SUBSCRIPTION,
    }
    for name in ("PLAY", "APPLE"):
        env[f"VAYAD_{name}_TEST_USERS"] = ""
        env[f"VAYAD_{name}_TEST_CHECKOUT"] = "0"
        env[f"VAYAD_{name}_LIVE_CHECKOUT"] = "1"
        env[f"VAYAD_{name}_LIVE_VERIFICATION"] = "1"
    for name, value in env.items():
        monkeypatch.setenv(name, value)
    mock = Mock(spec=delivery.StoreLedger)
    mock.register.return_value = True
    mock.apply.return_value = "ok"
    mock.attempt.side_effect = iter(range(1, 100))
    mock.due.return_value = None
    monkeypatch.setattr(delivery, "StoreLedger", Mock(return_value=mock))
    return mock


def live_play(client: Any, *, pending: bool = True) -> dict[str, Any]:
    order = play_order(client)
    order.pop("testPurchase")
    if not pending:
        order["acknowledgementState"] = "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED"
    return order


@pytest.mark.parametrize("store", ["apple", "play"])
def test_catalog_requires_existing_signed_in_owner(api: Http, ledger: Mock, store: Literal["play","apple"]) -> None:
    client, resolver, network = api
    lookup = {"store": store}
    assert client.post(CATALOG, json=lookup, headers={"Authorization": ""}).status_code == 401
    resolver.resolve.return_value = auth.Membership("owner", False, suspended=True)
    assert client.post(CATALOG, json=lookup).status_code == 423
    ledger.register.assert_not_called()
    resolver.resolve.return_value = auth.Membership("owner", False)
    result = client.post(CATALOG, json=lookup)
    assert result.json()["mode"] == "live" and result.json()["purchasable"]
    assert result.json()["account"] == BOX.account(store, USER_ID)
    ledger.register.assert_called_once_with(USER_ID, store, result.json()["account"])
    assert result.headers["cache-control"] == "no-store" and USER_ID not in result.text
    resolver.resolve.return_value = auth.Membership("owner", True)
    assert not client.post(CATALOG, json=lookup).json()["purchasable"]
    ledger.register.return_value = False
    assert client.post(CATALOG, json=lookup).json() == {"mode": "off"}
    ledger.register.side_effect = psycopg.OperationalError("private db info")
    assert client.post(CATALOG, json=lookup).json() == {"mode": "off"}
    network.assert_not_called()


@pytest.mark.parametrize("key,value", [
    ("VERCEL", "0"), ("VERCEL_ENV", "development"), ("VERCEL_TARGET_ENV", "preview"),
    ("VAYAD_STORE_DATABASE_URL", "postgresql://postgres@db.example.test/postgres"),
    ("VAYAD_STORE_BINDING_KEY", KEY), ("VAYAD_STORE_ENCRYPTION_KEY", KEY),
    ("VAYAD_STORE_ENCRYPTION_KEY", base64.b64encode(BOX.binding).decode()),
    ("VAYAD_PLAY_LIVE_VERIFICATION", "true"), ("VAYAD_PLAY_TEST_USERS", USER_ID),
    ("VAYAD_PLAY_TEST_USERS", "*"), ("VAYAD_STORE_PLAY_SUBSCRIPTION", "wrong"),
    ("VAYAD_STORE_PLAY_PUSH_EMAIL", "personal@example.test"), ("VAYAD_STORE_PLAY_PRIVATE_KEY", ""),
])
def test_bad_config_never_sells_or_verifies(
    api: Http, ledger: Mock, monkeypatch: pytest.MonkeyPatch, key: str, value: str,
) -> None:
    client, _, network = api
    monkeypatch.setenv(key, value)
    assert client.post(CATALOG, json={"store": "play"}).json() == {"mode": "off"}
    assert client.post(VERIFY, json=ACTIVE).status_code == 403
    assert not ledger.mock_calls and not network.mock_calls


def test_no_test_live_fallback(api: Http, ledger: Mock, monkeypatch: pytest.MonkeyPatch) -> None:
    client, _, network = api
    assert client.post(VERIFY, json=PLAY).status_code == 403
    monkeypatch.setenv("VAYAD_PLAY_TEST_USERS", USER_ID)
    monkeypatch.setenv("VAYAD_PLAY_TEST_CHECKOUT", "1")
    assert client.post(CATALOG, json={"store": "play"}).json()["mode"] == "test"
    assert client.post(VERIFY, json=ACTIVE).status_code == 403
    assert not ledger.mock_calls and not network.mock_calls


def test_google_durable_grant_then_ack_then_refresh(
    api: Http, ledger: Mock, caplog: pytest.LogCaptureFixture,
) -> None:
    client, _, network = api
    order = live_play(client)
    final = live_play(client, pending=False)
    network.side_effect = [OAUTH, response(order), (204, {}, b""), response(final)]
    sequence = Mock()
    sequence.attach_mock(network, "exchange")
    sequence.attach_mock(ledger, "db")
    result = client.post(VERIFY, json=ACTIVE)
    assert result.status_code == 200
    assert result.json() == {"mode": "live", "state": "ACTIVE", "active": True,
                             "plan": "annual", "expires_at": final["lineItems"][0]["expiryTime"]}
    calls = [name for name, _, _ in sequence.mock_calls if name != "db.register"]
    assert calls.index("db.apply") < [i for i, v in enumerate(calls) if v == "exchange"][2]
    assert ledger.apply.call_count == 2
    token = PLAY["purchase_token"]
    assert [c.args[:2] for c in network.call_args_list] == [
        ("POST", GOOGLE), ("GET", PUBLISHER + "subscriptionsv2/tokens/" + token),
        ("POST", PUBLISHER + "subscriptions/vayad_premium/tokens/" + token + ":acknowledge"),
        ("GET", PUBLISHER + "subscriptionsv2/tokens/" + token)]
    assert token not in result.text + caplog.text and "fixture-access" not in result.text + caplog.text
    assert token not in str(ledger.mock_calls)


@pytest.mark.parametrize("case", ["wrong_account", "test", "invalid", "unavailable", "stale", "retired",
                                  "unknown", "conflict", "ack_failed", "unconfirmed"])
def test_never_ack_before_verification_and_committed_access(api: Http, ledger: Mock, case: str) -> None:
    client, _, network = api
    order = live_play(client)
    if case == "test":
        order["testPurchase"] = {}
    elif case == "invalid":
        order["subscriptionState"] = "SUBSCRIPTION_STATE_PENDING"
    elif case == "wrong_account":
        order["externalAccountIdentifiers"]["obfuscatedExternalAccountId"] = "0" * 64
    elif case == "unavailable":
        ledger.apply.side_effect = psycopg.OperationalError("private")
    elif case in {"stale", "retired", "unknown", "conflict"}:
        ledger.apply.return_value = case
    network.side_effect = [OAUTH, response(order), response({}, 503 if case == "ack_failed" else 200),
                           response(order)]
    result = client.post(VERIFY, json=ACTIVE)
    assert result.status_code == 503 and "private" not in result.text
    if case in {"test", "invalid", "wrong_account"}:
        ledger.apply.assert_not_called()
    if case not in {"ack_failed", "unconfirmed"}:
        assert network.call_count == 2


def test_restore_and_refunds_continue_after_sales_are_paused(
    api: Http, ledger: Mock, monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, _, network = api
    monkeypatch.setenv("VAYAD_PLAY_LIVE_CHECKOUT", "0")
    assert not client.post(CATALOG, json={"store": "play"}).json()["purchasable"]
    order = live_play(client, pending=False)
    network.side_effect = [OAUTH, response(order), OAUTH, response(order | {
        "subscriptionState": "SUBSCRIPTION_STATE_EXPIRED"})]
    assert client.post(VERIFY, json=ACTIVE).json()["active"]
    assert client.post(VERIFY, json=ACTIVE).json()["active"] is False
    assert ledger.apply.call_count == 2


def test_apple_purchase_and_notice_refresh_authoritative_status(
    api: Http, ledger: Mock, trust_fixture: Mock, monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, _, network = api
    catalog, status, parts = apple_data()
    monkeypatch.setenv("VAYAD_STORE_APPLE_ROOT_DER", base64.b64encode(catalog.root_der).decode())
    monkeypatch.setenv("VAYAD_STORE_APPLE_MONTHLY", catalog.monthly_product)
    account = client.post(CATALOG, json={"store": "apple"}).json()["account"]
    ms = int(datetime.now(UTC).timestamp() * 1000)
    parts["tx"].update(appAccountToken=account, purchaseDate=ms-30000, signedDate=ms, expiresDate=ms+86400000)
    parts["renewal"].update(signedDate=ms)
    tx = sign(parts, parts["tx"])
    parts["status"].update(signedTransactionInfo=tx, signedRenewalInfo=sign(parts, parts["renewal"]))
    network.return_value = response(status)
    result = client.post(VERIFY, json=APP | {"mode": "live"})
    assert result.json()["active"] and result.json()["mode"] == "live"
    assert network.call_args.args[:2] == ("GET", "https://api.storekit.apple.com/inApps/v1/subscriptions/123")
    data = {k: status[k] for k in ("appAppleId", "bundleId", "environment")}
    data["signedTransactionInfo"] = tx
    notice = {"version": "2.0", "notificationUUID": account, "data": data, "signedDate": ms,
              "notificationType": "DID_RENEW"}
    payload = {"signedPayload": sign(parts, notice)}
    parts["status"]["status"] = 5
    network.return_value = response(status)
    assert client.post(PUSH+"apple", json=payload).status_code == 200
    assert not ledger.apply.call_args.args[3].active
    ledger.apply.return_value = "duplicate"
    assert client.post(PUSH+"apple", json=payload).status_code == 200
    count = network.call_count
    assert client.post(PUSH+"apple", json=payload | {"extra": "value"}).status_code == 400
    assert client.post(PUSH+"apple", json={"signedPayload": "not.valid.apple"}).status_code == 400
    assert network.call_count == count


def test_play_oidc_auth_before_store_lookup(api: Http, ledger: Mock) -> None:
    client, _, network = api
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    pub = jwt.algorithms.RSAAlgorithm.to_jwk(key.public_key(), as_dict=True)
    jwks = response({"keys": [pub | {"kid": "fixture", "alg": "RS256"}]})
    now = int(datetime.now(UTC).timestamp())
    claims = {"iss": "https://accounts.google.com", "aud": PLAY_AUDIENCE, "sub": "17427",
              "email": PUSH_EMAIL, "email_verified": True, "exp": now+300, "iat": now-5}
    signed = jwt.encode(claims, key, algorithm="RS256", headers={"kid": "fixture"})
    headers = {"Authorization": "Bearer " + signed}
    event = {"version": "1.0", "packageName": "com.nasrinai.vayad", "eventTimeMillis": str(now*1000),
             "subscriptionNotification": {"purchaseToken": PLAY["purchase_token"], "notificationType": 3}}
    payload = {"subscription": SUBSCRIPTION, "message": {"messageId": "1234",
               "data": base64.b64encode(json.dumps(event).encode()).decode()}}
    assert client.post(PUSH+"play", json=payload, headers={"Authorization": ""}).status_code == 401
    network.assert_not_called()
    network.side_effect = [jwks, OAUTH, response(live_play(client, pending=False))]
    assert client.post(PUSH+"play", json=payload, headers=headers).status_code == 200
    assert network.call_args_list[0].args[:2] == ("GET", "https://www.googleapis.com/oauth2/v3/certs")
    ledger.apply.assert_called_once()
    network.side_effect = [jwks, OAUTH, response(live_play(client, pending=False))]
    ledger.apply.return_value = "conflict"
    assert client.post(PUSH+"play", json=payload, headers=headers).status_code == 503


def test_authenticated_poll_opens_encrypted_reference_and_repairs_access(api: Http, ledger: Mock) -> None:
    client, _, network = api
    assert client.get(POLL).status_code == 401
    token = PLAY["purchase_token"]
    ref = BOX.fingerprint("play", token)
    ledger.due.side_effect = [None, (ref, BOX.seal("play", token)), None]
    network.side_effect = [OAUTH, response(live_play(client, pending=False))]
    result = client.get(POLL, headers={"Authorization": "Bearer " + SECRET})
    assert result.status_code == 200 and result.json()["processed"] == 1
    ledger.apply.assert_called_once()
    assert token not in result.text
    config = json.loads(Path("vercel.json").read_text())
    assert [cron["path"] for cron in config["crons"]].count(POLL) == 1


def test_notification_size_and_duplicate_field_boundaries(api: Http, ledger: Mock) -> None:
    client, _, network = api
    raw = b'{"signedPayload":"a","signedPayload":"b"}'
    headers = {"Content-Type": "application/json"}
    assert client.post(PUSH+"apple", content=raw, headers=headers).status_code == 400
    assert client.post(PUSH+"apple", json={"signedPayload": "a"*104000}).status_code == 413
    assert client.post(PUSH+"play", json={"message": "a"*17000}).status_code == 413
    assert client.post(PUSH+"apple", json={"signedPayload": "a"*20000}).status_code == 400
    network.assert_not_called()
    ledger.apply.assert_not_called()


def test_user_session_never_substitutes_for_provider_or_job_credentials(
    api: Http, ledger: Mock, monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, _, network = api
    assert client.get(POLL).status_code == 401
    assert client.post(PUSH+"apple", json={"signedPayload": "forged"}).status_code == 400
    assert client.post(PUSH+"play", json={"subscription": "other"}).status_code == 400
    assert client.post(PUSH+"unknown", json={}).status_code == 422
    for store in ("apple", "play"):
        monkeypatch.setenv(f"VAYAD_{store.upper()}_LIVE_VERIFICATION", "0")
        assert client.post(PUSH+store, json={}).status_code == 503
    assert client.get(POLL, headers={"Authorization": "Bearer "+SECRET}).json() == {"processed": 0}
    assert not ledger.mock_calls
    network.assert_not_called()
