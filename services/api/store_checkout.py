"""TestFlight and Play license-test checkout. These results never change a live plan."""
import base64
import os
import re
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Annotated, Literal
from urllib.parse import urlencode

import jwt
from cryptography import x509
from cryptography.exceptions import UnsupportedAlgorithm
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec, rsa
from fastapi import APIRouter, HTTPException
from pydantic import Field

from .apple_billing import BUNDLE, AppleSandbox
from .auth import UUID, VerifiedPrincipal
from .domain import StrictModel
from .personal_drafts import PersonalOwner
from .play_billing import PlaySandbox
from .provider_http import ProviderHttpTransport, ProviderTransportError, store_track_enabled
from .store_billing import SandboxAccount, VerificationError, account_binding, store_object

router = APIRouter(prefix="/api/v1/store")
Store = Literal["apple", "play"]
GOOGLE_TOKEN = "https://oauth2.googleapis.com/token"
PUBLISHER_SCOPE = "https://www.googleapis.com/auth/androidpublisher"


class CatalogRequest(StrictModel):
    store: Store


class StoreUnavailable(StrictModel):
    mode: Literal["off"] = "off"


class TestCatalog(StrictModel):
    mode: Literal["test"] = "test"
    account: str = Field(repr=False)
    monthly: str
    annual: str


class AppleCatalog(TestCatalog):
    store: Literal["apple"] = "apple"
    group: str


class PlayCatalog(TestCatalog):
    store: Literal["play"] = "play"
    product: str


class AppleLookup(StrictModel):
    store: Literal["apple"]
    original_id: str = Field(pattern=r"^[1-9][0-9]{0,31}$", repr=False)
    transaction_id: str = Field(pattern=r"^[1-9][0-9]{0,31}$", repr=False)


class PlayLookup(StrictModel):
    store: Literal["play"]
    purchase_token: str = Field(pattern=r"^[A-Za-z0-9._~-]{1,4096}$", repr=False)


class TestReceipt(StrictModel):
    mode: Literal["test"] = "test"
    plan: Literal["monthly", "annual"]
    state: str
    expires_at: datetime
    active: bool


@dataclass(frozen=True, slots=True, repr=False)
class AppleSetup:
    catalog: AppleSandbox
    issuer: str
    key_id: str
    key: ec.EllipticCurvePrivateKey

    def bearer(self, now: datetime) -> str:
        issued = int(now.timestamp())
        return jwt.encode({"iss": self.issuer, "iat": issued, "exp": issued + 300,
                           "aud": "appstoreconnect-v1", "bid": BUNDLE},
                          self.key, algorithm="ES256", headers={"kid": self.key_id})


@dataclass(frozen=True, slots=True, repr=False)
class PlaySetup:
    catalog: PlaySandbox
    email: str
    key: rsa.RSAPrivateKey

    def bearer(self, now: datetime, http: ProviderHttpTransport) -> str:
        issued = int(now.timestamp())
        assertion = jwt.encode({"iss": self.email, "aud": GOOGLE_TOKEN, "scope": PUBLISHER_SCOPE,
                                "iat": issued, "exp": issued + 300}, self.key, algorithm="RS256")
        status, _, raw = http.post(GOOGLE_TOKEN, headers={
            "Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json",
        }, body=urlencode({"grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer",
                           "assertion": assertion}).encode("ascii"))
        if status != 200:
            raise ProviderTransportError("Publisher unavailable")
        response = store_object(raw)
        token = response.get("access_token")
        if (response.get("token_type") != "Bearer" or not isinstance(token, str)
                or not re.fullmatch(r"[A-Za-z0-9._~+/-]{1,4096}={0,2}", token)):
            raise VerificationError("Publisher credentials unavailable")
        return token


def _setup(store: Store, owner: VerifiedPrincipal) -> tuple[SandboxAccount, AppleSetup | PlaySetup] | None:
    """No wildcard, email, device, client capability or subscription bypass."""
    platform = "VAYAD_" + store.upper() + "_TEST_"
    users = [s.strip() for s in os.getenv(platform + "USERS", "").split(",")]
    if (not store_track_enabled(store) or owner.suspended
            or owner.subject not in users or len(users) > 100
            or not all(UUID.fullmatch(user) for user in users)):
        return None
    try:
        account = account_binding(owner, base64.b64decode(os.environ["VAYAD_STORE_TEST_KEY"], validate=True))
        prefix = "VAYAD_STORE_" + store.upper() + "_"
        pem = os.environ[prefix + "PRIVATE_KEY"].replace("\\n", "\n").encode("ascii")
        key = serialization.load_pem_private_key(pem, password=None)
        if store == "apple":
            issuer, kid = os.environ[prefix + "ISSUER_ID"], os.environ[prefix + "KEY_ID"]
            if (not isinstance(key, ec.EllipticCurvePrivateKey) or not isinstance(key.curve, ec.SECP256R1)
                    or not UUID.fullmatch(issuer.lower()) or not re.fullmatch("[A-Z0-9]{10}", kid)):
                return None
            root = base64.b64decode(os.environ[prefix + "ROOT_DER"], validate=True)
            cert = x509.load_der_x509_certificate(root)
            if not cert.extensions.get_extension_for_class(x509.BasicConstraints).value.ca:
                return None
            catalog = AppleSandbox(os.getenv(prefix + "MONTHLY", BUNDLE + ".premium.monthly"),
                                   os.getenv(prefix + "ANNUAL", BUNDLE + ".premium.annual"),
                                   os.environ[prefix + "GROUP"], root)
            return account, AppleSetup(catalog, issuer, kid, key)
        email = os.environ[prefix + "EMAIL"]
        if (not isinstance(key, rsa.RSAPrivateKey) or key.key_size < 2048
                or not re.fullmatch(r"[a-z0-9-]+@[a-z0-9-]+\.iam\.gserviceaccount\.com", email)):
            return None
        play = PlaySandbox(os.getenv(prefix + "PRODUCT", "vayad_premium"),
                           os.getenv(prefix + "MONTHLY", "monthly"),
                           os.getenv(prefix + "ANNUAL", "annual"))
        return account, PlaySetup(play, email, key)
    except (KeyError, ValueError, TypeError, UnsupportedAlgorithm, x509.ExtensionNotFound,
            x509.DuplicateExtension, x509.UnsupportedGeneralNameType):
        return None


@router.post("/catalog", operation_id="getStoreTestCatalog")
def store_catalog(body: CatalogRequest, owner: PersonalOwner) -> StoreUnavailable | AppleCatalog | PlayCatalog:
    config = _setup(body.store, owner)
    if config is None:
        return StoreUnavailable()
    account, setup = config
    if isinstance(setup, AppleSetup):
        return AppleCatalog(account=str(account.apple), group=setup.catalog.group,
                            monthly=setup.catalog.monthly_product, annual=setup.catalog.annual_product)
    return PlayCatalog(account=account.play, product=setup.catalog.product,
                       monthly=setup.catalog.monthly_base_plan, annual=setup.catalog.annual_base_plan)


@router.post("/verify", operation_id="verifyStoreTestPurchase")
def verify_store_purchase(body: Annotated[AppleLookup | PlayLookup, Field(discriminator="store")],
                          owner: PersonalOwner) -> TestReceipt:
    config = _setup(body.store, owner)
    if config is None:
        raise HTTPException(403, "Store testing unavailable")
    account, setup = config
    http = ProviderHttpTransport()
    now = datetime.now(UTC)
    try:
        if isinstance(body, AppleLookup) and isinstance(setup, AppleSetup):
            result = setup.catalog.testflight(
                body.original_id, transaction_id=body.transaction_id, access_token=setup.bearer(now),
                expected=account.apple, now=now, http=http,
            )
        elif isinstance(body, PlayLookup) and isinstance(setup, PlaySetup):
            if body.purchase_token in {".", ".."}:
                raise HTTPException(422, "Invalid store request")
            result = setup.catalog.license_test(
                body.purchase_token, access_token=setup.bearer(now, http),
                expected_account=account.play, now=now, http=http,
            )
        else:
            raise VerificationError("Store mismatch")
        return TestReceipt(plan=result.plan, state=result.state, expires_at=result.expires_at,
                           active=result.test_access)
    except (ProviderTransportError, ValueError, TypeError, RecursionError, jwt.PyJWTError):
        raise HTTPException(503, "Could not confirm this test purchase") from None
