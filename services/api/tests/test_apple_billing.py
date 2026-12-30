"""Generated certificates and mock HTTPS only. No real store keys or purchases."""
import json
from base64 import b64encode
from datetime import UTC, datetime, timedelta
from typing import Any
from unittest.mock import MagicMock

import jwt
import pytest
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec

from services.api import provider_http
from services.api.apple_billing import AppleSandbox
from services.api.auth import VerifiedPrincipal
from services.api.store_billing import VerificationError, sandbox_account

NOW = datetime(2026, 12, 28, tzinfo=UTC)
MS = int(NOW.timestamp()) * 1000
OWNER = VerifiedPrincipal("00000000-0000-4000-8000-000000000001", "personal", False)
KEY = bytes(range(32))


def chain(*, omit_purpose: int = -1, when: datetime = NOW) -> tuple[ec.EllipticCurvePrivateKey, list[str], bytes]:
    certs = []
    previous = ec.generate_private_key(ec.SECP256R1())
    issuer = x509.Name([])
    for i, oid in enumerate((None, "1.2.840.113635.100.6.2.1", "1.2.840.113635.100.6.11.1")):
        key = ec.generate_private_key(ec.SECP256R1()) if i else previous
        ca = i < 2
        name = x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME, f"fixture-{i}")])
        builder = (x509.CertificateBuilder().subject_name(name).issuer_name(issuer if i else name)
                   .serial_number(i + 1).public_key(key.public_key())
                   .not_valid_before(when - timedelta(days=1))
                   .not_valid_after(when + timedelta(days=1))
                   .add_extension(x509.SubjectKeyIdentifier.from_public_key(key.public_key()), False)
                   .add_extension(x509.AuthorityKeyIdentifier.from_issuer_public_key(
                       previous.public_key()), False)
                   .add_extension(x509.BasicConstraints(ca, None), critical=True)
                   .add_extension(x509.KeyUsage(not ca, False, False, False, False,
                                                 ca, ca, False, False), critical=True))
        if oid and i != omit_purpose:
            builder = builder.add_extension(
                x509.UnrecognizedExtension(x509.ObjectIdentifier(oid), b"\x05\x00"), False,
            )
        certs.append(builder.sign(previous, hashes.SHA256()).public_bytes(serialization.Encoding.DER))
        issuer, previous = name, key
    return key, [b64encode(cert).decode() for cert in reversed(certs)], certs[0]


@pytest.fixture
def sandbox(monkeypatch: pytest.MonkeyPatch) -> tuple[AppleSandbox, MagicMock, dict[str, Any]]:
    monkeypatch.setenv("VERCEL_ENV", "development")
    monkeypatch.delenv("VERCEL", raising=False)
    monkeypatch.delenv("VERCEL_TARGET_ENV", raising=False)
    transport = MagicMock()
    monkeypatch.setattr(provider_http, "HTTPSConnection", transport)
    key, headers, root = chain()
    catalog = AppleSandbox("fixture.month", "fixture.year", "23", root)
    return catalog, transport, {
        "key": key, "headers": headers, "status": 1,
        "transaction": {
            "environment": "Sandbox", "bundleId": "com.nasrinai.vayad",
            "type": "Auto-Renewable Subscription", "inAppOwnershipType": "PURCHASED",
            "appAccountToken": str(sandbox_account(OWNER, KEY).apple),
            "subscriptionGroupIdentifier": "23", "productId": "fixture.month",
            "originalTransactionId": "123", "transactionId": "456",
            "purchaseDate": MS - 30000, "signedDate": MS, "expiresDate": MS + 60000,
        },
    }


def restore(catalog: AppleSandbox, transport: MagicMock, data: dict[str, Any]) -> Any:
    signed = jwt.encode(data["transaction"], data["key"], algorithm="ES256",
                        headers={"x5c": data["headers"]})
    last = {"originalTransactionId": "123", "status": data["status"], "signedTransactionInfo": signed}
    if "renewal" in data:
        last["signedRenewalInfo"] = jwt.encode(
            data["renewal"], data["key"], algorithm="ES256", headers={"x5c": data["headers"]},
        )
    body = {"environment": "Sandbox", "bundleId": "com.nasrinai.vayad",
            "data": [{"subscriptionGroupIdentifier": "23", "lastTransactions": [last]}]}
    response = transport.return_value.getresponse.return_value.__enter__.return_value
    response.status = data.get("http", 200)
    raw = json.dumps(body).encode()
    response.read.return_value = raw
    response.length = len(raw)
    return catalog.restore("123", access_token="fake.test.token", identity=OWNER,
                           binding_key=KEY, now=NOW)


def test_renew_restore_and_revoke(sandbox: tuple[AppleSandbox, MagicMock, dict[str, Any]]) -> None:
    _, transport, data = sandbox
    assert restore(*sandbox).test_access
    assert transport.call_args.args == ("api.storekit-sandbox.apple.com",)
    assert transport.return_value.request.call_args.args == ("GET", "/inApps/v1/subscriptions/123")
    data["transaction"].update(transactionId="789", productId="fixture.year", expiresDate=MS + 90000)
    result = restore(*sandbox)
    assert result.plan == "annual" and result.expires_at == NOW + timedelta(seconds=90)
    data["transaction"]["revocationDate"] = MS
    assert not restore(*sandbox).test_access
    assert transport.return_value.request.call_count == 3 and not OWNER.premium


@pytest.mark.parametrize("field,value", [
    ("environment", "Production"), ("bundleId", "another"), ("productId", "other"),
    ("originalTransactionId", "999"), ("appAccountToken", "00000000-0000-4000-8000-000000000002"),
    ("inAppOwnershipType", "FAMILY_SHARED"), ("type", "Consumable"),
    ("signedDate", MS + 600000), ("subscriptionGroupIdentifier", "other"),
    ("purchaseDate", True), ("expiresDate", "never"),
])
def test_invalid_claims(sandbox: tuple[AppleSandbox, MagicMock, dict[str, Any]],
                        field: str, value: object) -> None:
    sandbox[2]["transaction"][field] = value
    with pytest.raises(VerificationError):
        restore(*sandbox)


@pytest.mark.parametrize("status", [2, 3, 4, 5])
def test_inactive(sandbox: tuple[AppleSandbox, MagicMock, dict[str, Any]], status: int) -> None:
    sandbox[2]["status"] = status
    assert not restore(*sandbox).test_access


@pytest.mark.parametrize("case", ["untrusted", "wrong-key", "hosted", "redirect", "status"])
def test_unverified(sandbox: tuple[AppleSandbox, MagicMock, dict[str, Any]],
                    monkeypatch: pytest.MonkeyPatch, case: str) -> None:
    _, transport, data = sandbox
    if case == "untrusted":
        data["key"], data["headers"], _ = chain()
    elif case == "wrong-key":
        data["key"] = ec.generate_private_key(ec.SECP256R1())
    elif case == "hosted":
        monkeypatch.setenv("VERCEL", "1")
    elif case == "redirect":
        data["http"] = 302
    else:
        data["status"] = True
    with pytest.raises(VerificationError) as exc:
        restore(*sandbox)
    assert "fake.test.token" not in str(exc.value)
    assert transport.call_count == (0 if case == "hosted" else 1)


def test_cancellation_does_not_extend_paid_time(
    sandbox: tuple[AppleSandbox, MagicMock, dict[str, Any]],
) -> None:
    data = sandbox[2]
    data["renewal"] = {
        "originalTransactionId": "123", "environment": "Sandbox", "productId": "fixture.month",
        "signedDate": MS, "autoRenewStatus": 0,
    }
    result = restore(*sandbox)
    assert result.test_access and result.state == "CANCELED"
    data["transaction"]["expiresDate"] = MS
    assert not restore(*sandbox).test_access


def test_only_signed_grace_can_extend_expired_period(
    sandbox: tuple[AppleSandbox, MagicMock, dict[str, Any]],
) -> None:
    data = sandbox[2]
    data["transaction"]["expiresDate"] = MS - 1000
    data["status"] = 4
    assert not restore(*sandbox).test_access
    data["renewal"] = {
        "originalTransactionId": "123", "environment": "Sandbox", "productId": "fixture.month",
        "signedDate": MS, "autoRenewStatus": 1, "gracePeriodExpiresDate": MS + 1,
    }
    result = restore(*sandbox)
    assert result.test_access and result.expires_at == NOW + timedelta(milliseconds=1)
    data["renewal"]["gracePeriodExpiresDate"] = MS
    assert not restore(*sandbox).test_access
    data["renewal"]["originalTransactionId"] = "987"
    with pytest.raises(VerificationError):
        restore(*sandbox)


@pytest.mark.parametrize("original_id,token", [
    ("..", "x.y.z"), ("123?query", "x.y.z"), ("123", "a.b.c\r\n"), ("123", "a" * 5000),
])
def test_rejects_unsafe_request(
    sandbox: tuple[AppleSandbox, MagicMock, dict[str, Any]], original_id: str, token: str,
) -> None:
    with pytest.raises(provider_http.ProviderTransportError):
        provider_http.ProviderHttpTransport().apple_test_subscription(original_id, access_token=token)
    sandbox[1].assert_not_called()


@pytest.mark.parametrize("omit", [1, 2])
def test_certificate_chain_requires_both_apple_purposes(
    sandbox: tuple[AppleSandbox, MagicMock, dict[str, Any]], omit: int,
) -> None:
    _, transport, data = sandbox
    data["key"], data["headers"], root = chain(omit_purpose=omit)
    catalog = AppleSandbox("fixture.month", "fixture.year", "23", root)
    with pytest.raises(VerificationError):
        restore(catalog, transport, data)


@pytest.mark.parametrize("field,value", [
    ("isUpgraded", True), ("revocationReason", 0), ("expiresDate", MS),
])
def test_no_access_despite_active_envelope(
    sandbox: tuple[AppleSandbox, MagicMock, dict[str, Any]], field: str, value: object,
) -> None:
    sandbox[2]["transaction"][field] = value
    assert not restore(*sandbox).test_access


def test_server_configuration_cannot_be_missing(
    sandbox: tuple[AppleSandbox, MagicMock, dict[str, Any]],
) -> None:
    with pytest.raises(VerificationError):
        sandbox_account(OWNER, b"")
    with pytest.raises(VerificationError):
        AppleSandbox("fixture.month", "fixture.month", "23", sandbox[0].root_der)
    sandbox[1].assert_not_called()
