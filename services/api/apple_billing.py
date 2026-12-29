"""App Store sandbox status reads. No device-supplied JWS or production grants."""
import re
from base64 import b64decode
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any, Literal
from uuid import UUID

import jwt
from cryptography import x509
from cryptography.exceptions import UnsupportedAlgorithm
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.verification import Criticality, ExtensionPolicy, PolicyBuilder, Store
from cryptography.x509.verification import VerificationError as ChainError

from .auth import VerifiedPrincipal
from .provider_http import ProviderHttpTransport, ProviderTransportError
from .store_billing import TestPurchaseStatus, VerificationError, sandbox_account, store_object

BUNDLE = "com.nasrinai.vayad"
STATES = {1: "ACTIVE", 2: "EXPIRED", 3: "BILLING_RETRY", 4: "GRACE_PERIOD", 5: "REVOKED"}


def _time(value: object) -> datetime:
    if type(value) is not int or value <= 0:
        raise VerificationError("Invalid transaction time")
    return datetime(1970, 1, 1, tzinfo=UTC) + timedelta(milliseconds=value)


def _single(values: object) -> dict[str, Any]:
    if not isinstance(values, list) or len(values) != 1 or not isinstance(values[0], dict):
        raise VerificationError("Ambiguous subscription status")
    return values[0]


def _signed_payload(token: str, root_der: bytes, now: datetime) -> dict[str, Any]:
    if not re.fullmatch(r"[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+){2}", token):
        raise VerificationError("Invalid signed transaction")
    header = store_object(jwt.utils.base64url_decode(token.split(".")[0]))
    chain = header["x5c"]
    if (header["alg"] != "ES256" or "crit" in header or "b64" in header
            or not isinstance(chain, list) or len(chain) != 3):
        raise VerificationError("Invalid transaction header")
    # Trust only the server-provisioned Apple root. No network fetches from certificate URLs.
    if b64decode(chain[2], validate=True) != root_der:
        raise VerificationError("Untrusted transaction root")
    leaf, issuer, root = [
        x509.load_der_x509_certificate(b64decode(value, validate=True)) for value in chain
    ]
    # These are data-signing certificates, with Apple-specific purpose extensions.
    # They do not require TLS subject alternative names or a client-auth EKU.
    ee = (ExtensionPolicy.permit_all()
          .require_present(x509.KeyUsage, Criticality.AGNOSTIC, None)
          .require_present(x509.BasicConstraints, Criticality.AGNOSTIC, None))
    verifier = (PolicyBuilder().store(Store([root])).time(now).max_chain_depth(1)
                .extension_policies(ca_policy=ExtensionPolicy.webpki_defaults_ca(), ee_policy=ee)
                .build_client_verifier())
    verified = verifier.verify(leaf, [issuer])
    if (verified.chain != [leaf, issuer, root]
            or leaf.extensions.get_extension_for_class(x509.BasicConstraints).value.ca
            or not leaf.extensions.get_extension_for_class(x509.KeyUsage).value.digital_signature):
        raise VerificationError("Invalid certificate purpose")
    leaf.extensions.get_extension_for_oid(x509.ObjectIdentifier("1.2.840.113635.100.6.11.1"))
    issuer.extensions.get_extension_for_oid(x509.ObjectIdentifier("1.2.840.113635.100.6.2.1"))
    public_key = leaf.public_key()
    if not isinstance(public_key, ec.EllipticCurvePublicKey) or not isinstance(public_key.curve, ec.SECP256R1):
        raise VerificationError("Invalid signing key")
    jwt.decode(token, public_key, algorithms=["ES256"])
    return store_object(jwt.utils.base64url_decode(token.split(".")[1]))


@dataclass(frozen=True, slots=True)
class AppleSandbox:
    """Server configuration only. Never derive the root or catalog from a purchase."""
    monthly_product: str
    annual_product: str
    group: str
    root_der: bytes = field(repr=False)

    def __post_init__(self) -> None:
        if (not self.root_der or not re.fullmatch(r"[1-9][0-9]{0,31}", self.group)
                or self.monthly_product == self.annual_product
                or any(not re.fullmatch(r"[A-Za-z0-9._-]{1,100}", product)
                       for product in (self.monthly_product, self.annual_product))):
            raise VerificationError("Invalid Apple sandbox configuration")

    def restore(
        self, original_id: str, *, access_token: str, identity: VerifiedPrincipal,
        binding_key: bytes, now: datetime,
    ) -> TestPurchaseStatus:
        account = sandbox_account(identity, binding_key)
        return self._lookup(original_id, transaction_id=None, access_token=access_token,
                            expected=account.apple, now=now, http=ProviderHttpTransport())

    def testflight(
        self, original_id: str, *, transaction_id: str, access_token: str, expected: UUID,
        now: datetime, http: ProviderHttpTransport,
    ) -> TestPurchaseStatus:
        return self._lookup(original_id, transaction_id=transaction_id, access_token=access_token,
                            expected=expected, now=now, http=http)

    def _lookup(
        self, original_id: str, *, transaction_id: str | None, access_token: str, expected: UUID,
        now: datetime, http: ProviderHttpTransport,
    ) -> TestPurchaseStatus:
        if now.utcoffset() is None:
            raise VerificationError("Missing server time")
        try:
            raw = http.apple_test_subscription(original_id, access_token=access_token,
                                               track=transaction_id is not None)
            response = store_object(raw)
            group = _single(response["data"])
            last = _single(group["lastTransactions"])
            status = last["status"]
            if (response["bundleId"] != BUNDLE or response["environment"] != "Sandbox"
                    or group["subscriptionGroupIdentifier"] != self.group
                    or last["originalTransactionId"] != original_id
                    or type(status) is not int or status not in STATES):
                raise VerificationError("Unsupported subscription")
            tx = _signed_payload(last["signedTransactionInfo"], self.root_der, now)
            if (tx["environment"] != "Sandbox" or tx["bundleId"] != BUNDLE
                    or tx["originalTransactionId"] != original_id
                    or not re.fullmatch(r"[1-9][0-9]{0,31}", tx["transactionId"])
                    or tx["subscriptionGroupIdentifier"] != self.group
                    or tx["type"] != "Auto-Renewable Subscription"
                    or tx["inAppOwnershipType"] != "PURCHASED"
                    or (transaction_id is not None and tx["transactionId"] != transaction_id)
                    or UUID(tx["appAccountToken"]) != expected):
                raise VerificationError("Unsupported transaction")
            plan: Literal["monthly", "annual"]
            if tx["productId"] == self.monthly_product:
                plan = "monthly"
            elif tx["productId"] == self.annual_product:
                plan = "annual"
            else:
                raise VerificationError("Unsupported product")
            start, end = _time(tx["purchaseDate"]), _time(tx["expiresDate"])
            signed = _time(tx["signedDate"])
            if start >= end or signed < start or signed > now + timedelta(minutes=1):
                raise VerificationError("Invalid purchase interval")
            state = STATES[status]
            eligible = status == 1
            if "signedRenewalInfo" in last:
                renewal = _signed_payload(last["signedRenewalInfo"], self.root_der, now)
                renews = renewal["autoRenewStatus"]
                if (renewal["environment"] != "Sandbox"
                        or renewal["originalTransactionId"] != original_id
                        or renewal["productId"] != tx["productId"]
                        or type(renews) is not int or renews not in (0, 1)
                        or not start <= _time(renewal["signedDate"]) <= now + timedelta(minutes=1)):
                    raise VerificationError("Invalid renewal")
                if status == 1 and not renews:
                    state = "CANCELED"
                if status == 4 and renews and end <= now:
                    end = _time(renewal["gracePeriodExpiresDate"])
                    eligible = True
            if "revocationDate" in tx or "revocationReason" in tx:
                state, eligible = "REVOKED", False
            eligible = eligible and tx.get("isUpgraded", False) is False and start <= now < end
            return TestPurchaseStatus(plan, state, end, eligible)
        except (ProviderTransportError, ValueError, KeyError, AttributeError, TypeError,
                OverflowError, RecursionError, jwt.PyJWTError, UnsupportedAlgorithm, ChainError,
                x509.ExtensionNotFound, x509.DuplicateExtension, x509.UnsupportedGeneralNameType):
            # Certificate, JWS and provider errors may include private identifiers.
            raise VerificationError("Apple test purchase could not be verified") from None
