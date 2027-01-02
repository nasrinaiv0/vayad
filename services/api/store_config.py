"""Store signing keys and catalog configuration. No network access during setup."""
import base64
import os
import re
from dataclasses import dataclass
from datetime import datetime
from typing import Literal
from urllib.parse import urlencode

import jwt
from cryptography import x509
from cryptography.exceptions import UnsupportedAlgorithm
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec, rsa

from .apple_billing import BUNDLE, AppleSandbox
from .auth import UUID, VerifiedPrincipal
from .play_billing import PlaySandbox
from .provider_http import ProviderHttpTransport, ProviderTransportError, store_track_enabled
from .store_billing import SandboxAccount, VerificationError, account_binding, store_object

Store = Literal["apple", "play"]
GOOGLE_TOKEN = "https://oauth2.googleapis.com/token"
PUBLISHER_SCOPE = "https://www.googleapis.com/auth/androidpublisher"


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


def test_setup(store: Store, owner: VerifiedPrincipal) -> tuple[SandboxAccount, AppleSetup | PlaySetup] | None:
    """No wildcard, email, device, client capability or subscription bypass."""
    platform = "VAYAD_" + store.upper() + "_TEST_"
    users = [s.strip() for s in os.getenv(platform + "USERS", "").split(",")]
    if (not store_track_enabled(store) or owner.suspended
            or owner.subject not in users or len(users) > 100
            or not all(UUID.fullmatch(user) for user in users)):
        return None
    try:
        account = account_binding(owner, base64.b64decode(os.environ["VAYAD_STORE_TEST_KEY"], validate=True))
    except (KeyError, ValueError, TypeError):
        return None
    setup = credentials(store)
    return (account, setup) if setup is not None else None


def credentials(store: Store) -> AppleSetup | PlaySetup | None:
    try:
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
            return AppleSetup(catalog, issuer, kid, key)
        email = os.environ[prefix + "EMAIL"]
        if (not isinstance(key, rsa.RSAPrivateKey) or key.key_size < 2048
                or not re.fullmatch(r"[a-z0-9-]+@[a-z0-9-]+\.iam\.gserviceaccount\.com", email)):
            return None
        play = PlaySandbox(os.getenv(prefix + "PRODUCT", "vayad_premium"),
                           os.getenv(prefix + "MONTHLY", "monthly"),
                           os.getenv(prefix + "ANNUAL", "annual"))
        return PlaySetup(play, email, key)
    except (KeyError, ValueError, TypeError, UnsupportedAlgorithm, x509.ExtensionNotFound,
            x509.DuplicateExtension, x509.UnsupportedGeneralNameType):
        return None
