"""Fixed HTTPS transport for the mail, Apple sign-in, Maya sandbox and store adapters."""

import os
import re
from contextlib import closing
from http.client import HTTPException, HTTPSConnection
from ssl import create_default_context
from typing import Literal
from urllib.parse import urlsplit

from .apple_revocation import REVOKE_URL, TOKEN_URL
from .google_revocation import GOOGLE_REVOKE_URL
from .mail import GmailAdapter, OutlookAdapter
from .mail_oauth import PROVIDERS
from .mail_tokens import MAX_TOKEN_RESPONSE_BYTES
from .maya import MAYA_SANDBOX_PAYMENTS
from .payments import MAX_EVENT_BYTES

TIMEOUT_SECONDS = 5.0
MAX_MAIL_RESPONSE_BYTES = 65_536
MAX_REQUEST_BYTES = 131_072

APPROVED_POSTS = {
    PROVIDERS["gmail"][1]: MAX_TOKEN_RESPONSE_BYTES,
    PROVIDERS["outlook"][1]: MAX_TOKEN_RESPONSE_BYTES,
    GmailAdapter.endpoint: MAX_MAIL_RESPONSE_BYTES,
    OutlookAdapter.endpoint: MAX_MAIL_RESPONSE_BYTES,
    TOKEN_URL: MAX_TOKEN_RESPONSE_BYTES,
    REVOKE_URL: MAX_TOKEN_RESPONSE_BYTES,
    GOOGLE_REVOKE_URL: MAX_TOKEN_RESPONSE_BYTES,
}
MAYA_PAYMENT = re.compile(
    re.escape(MAYA_SANDBOX_PAYMENTS)
    + r"/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}"
)
RETRY_AFTER_SECONDS = re.compile(r"[0-9]{1,5}")


class ProviderTransportError(OSError):
    """A transport failure with an operator-safe message."""


def _exchange(
    method: Literal["GET", "POST"], url: str, headers: dict[str, str], body: bytes | None,
    *, response_limit: int,
) -> tuple[int, dict[str, str], bytes]:
    # The caller checks the exact provider URL before this function sends credentials.
    endpoint = urlsplit(url)
    if endpoint.hostname is None:
        raise ProviderTransportError("Unknown provider host")
    if body is not None and len(body) > MAX_REQUEST_BYTES:
        raise ProviderTransportError("Provider request exceeds its size limit")
    try:
        with closing(HTTPSConnection(
            endpoint.hostname, timeout=TIMEOUT_SECONDS, context=create_default_context(),
        )) as connection:
            connection.request(method, endpoint.path, body=body, headers=headers)
            with connection.getresponse() as response:
                if response.status == 429:
                    retry = response.getheader("Retry-After", "").strip()
                    hint = {"Retry-After": retry} if RETRY_AFTER_SECONDS.fullmatch(retry) else {}
                    return response.status, hint, b""
                if not 200 <= response.status < 300:
                    # Never follow redirects or expose provider error bodies or headers.
                    return response.status, {}, b""
                declared = response.length
                if declared is not None and declared > response_limit:
                    raise ProviderTransportError("Provider response exceeds its size limit")
                data = response.read(response_limit + 1)
                if declared is not None and len(data) != declared:
                    raise ProviderTransportError("Provider response was incomplete")
                if len(data) > response_limit:
                    raise ProviderTransportError("Provider response exceeds its size limit")
                return response.status, {}, data
    except ProviderTransportError:
        raise
    except (HTTPException, OSError, ValueError):
        raise ProviderTransportError("Provider response could not be verified") from None


def store_sandbox_available() -> bool:
    """Only a local, explicitly selected development process may look up test purchases."""
    return (os.getenv("VERCEL_ENV") == "development" and not os.getenv("VERCEL")
            and os.getenv("VERCEL_TARGET_ENV", "development") == "development")


def store_track_enabled(store: Literal["apple", "play"]) -> bool:
    """Hosted test builds use separate explicit switches, never the developer transport."""
    return (os.getenv("VERCEL") == "1" and os.getenv("VERCEL_ENV") == "production"
            and os.getenv("VERCEL_TARGET_ENV", "production") == "production"
            and os.getenv(f"VAYAD_{store.upper()}_TEST_CHECKOUT") == "1")


def _publisher_headers(token: str, access_token: str) -> dict[str, str]:
    if (not re.fullmatch(r"[A-Za-z0-9._~-]{1,4096}", token) or token in {".", ".."}
            or not re.fullmatch(r"[A-Za-z0-9._~+/-]{1,4096}={0,2}", access_token)):
        raise ProviderTransportError("Invalid Play request")
    return {"Authorization": "Bearer " + access_token, "Accept": "application/json"}


_PUBLISHER = ("https://androidpublisher.googleapis.com/androidpublisher/v3/applications/"
              "com.nasrinai.vayad")


class ProviderHttpTransport:
    """An explicitly constructed transport. No provider operation runs on import."""

    def post(self, url: str, *, headers: dict[str, str], body: bytes) -> tuple[int, dict[str, str], bytes]:
        limit = APPROVED_POSTS.get(url)
        if limit is None:
            raise ProviderTransportError("URL is outside the approved provider endpoints")
        return _exchange("POST", url, headers, body, response_limit=limit)

    def get(self, url: str, *, headers: dict[str, str]) -> tuple[int, bytes]:
        if not MAYA_PAYMENT.fullmatch(url):
            raise ProviderTransportError("URL is outside the approved provider endpoints")
        status, _, data = _exchange("GET", url, headers, None, response_limit=MAX_EVENT_BYTES)
        return status, data

    def play_test_purchase(self, token: str, *, access_token: str, track: bool = False) -> bytes:
        """License testers install the real package. Local fixtures keep the debug package."""
        if not (store_track_enabled("play") if track else store_sandbox_available()):
            raise ProviderTransportError("Play sandbox disabled")
        headers = _publisher_headers(token, access_token)
        package = _PUBLISHER if track else _PUBLISHER + ".debug"
        endpoint = package + "/purchases/subscriptionsv2/tokens/" + token
        status, _, body = _exchange(
            "GET", endpoint, headers,
            None, response_limit=65536,
        )
        if status != 200:
            raise ProviderTransportError("Play purchase lookup unavailable")
        return body

    def acknowledge_play_test(self, token: str, *, product: str, access_token: str) -> None:
        """Only after verifying the license-test marker, account, order and base plan."""
        if not store_track_enabled("play") or not re.fullmatch(r"[a-z0-9][a-z0-9._]{0,39}", product):
            raise ProviderTransportError("Play test acknowledgment disabled")
        headers = _publisher_headers(token, access_token)
        endpoint = f"{_PUBLISHER}/purchases/subscriptions/{product}/tokens/{token}:acknowledge"
        status, _, _ = _exchange("POST", endpoint, {**headers, "Content-Type": "application/json"},
                                 b"{}", response_limit=4096)
        if status not in (200, 204):
            raise ProviderTransportError("Play test acknowledgment unavailable")

    def apple_test_subscription(self, original_id: str, *, access_token: str, track: bool = False) -> bytes:
        """Read only. The App Store server token never goes to a caller-selected host."""
        enabled = store_track_enabled("apple") if track else store_sandbox_available()
        if (not enabled or not re.fullmatch(r"[1-9][0-9]{0,31}", original_id)
                or len(access_token) > 4096
                or not re.fullmatch(r"[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+){2}", access_token)):
            raise ProviderTransportError("Apple sandbox unavailable")
        endpoint = "https://api.storekit-sandbox.apple.com/inApps/v1/subscriptions/" + original_id
        status, _, body = _exchange(
            "GET", endpoint, {"Authorization": "Bearer " + access_token, "Accept": "application/json"},
            None, response_limit=65536,
        )
        if status != 200:
            raise ProviderTransportError("Apple subscription lookup unavailable")
        return body

    def play_live_purchase(self, token: str, *, access_token: str) -> bytes:
        if not store_live_enabled("play"):
            raise ProviderTransportError("Play verification disabled")
        headers = _publisher_headers(token, access_token)
        endpoint = _PUBLISHER + "/purchases/subscriptionsv2/tokens/" + token
        return _store_json(endpoint, headers)

    def acknowledge_play_live(self, token: str, *, product: str, access_token: str) -> None:
        if not store_live_enabled("play") or not re.fullmatch(r"[a-z0-9][a-z0-9._]{0,39}", product):
            raise ProviderTransportError("Play acknowledgment disabled")
        headers = _publisher_headers(token, access_token)
        endpoint = f"{_PUBLISHER}/purchases/subscriptions/{product}/tokens/{token}:acknowledge"
        status, _, _ = _exchange("POST", endpoint, {**headers, "Content-Type": "application/json"},
                                 b"{}", response_limit=4096)
        if status not in (200, 204):
            raise ProviderTransportError("Play acknowledgment unavailable")

    def apple_live_subscription(self, original_id: str, *, access_token: str) -> bytes:
        if (not store_live_enabled("apple") or not re.fullmatch(r"[1-9][0-9]{0,31}", original_id)
                or len(access_token) > 4096
                or not re.fullmatch(r"[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+){2}", access_token)):
            raise ProviderTransportError("Apple verification unavailable")
        endpoint = "https://api.storekit.apple.com/inApps/v1/subscriptions/" + original_id
        return _store_json(endpoint, {"Authorization": "Bearer " + access_token,
                                      "Accept": "application/json"})

    def play_signing_keys(self) -> bytes:
        if not store_live_enabled("play"):
            raise ProviderTransportError("Play notifications disabled")
        return _store_json("https://www.googleapis.com/oauth2/v3/certs", {"Accept": "application/json"})


def _store_json(url: str, headers: dict[str, str]) -> bytes:
    status, _, body = _exchange("GET", url, headers, None, response_limit=131072)
    if status != 200:
        raise ProviderTransportError("Store lookup unavailable")
    return body


def store_live_enabled(store: Literal["apple", "play"]) -> bool:
    """Verification is independent of offering new purchases. Pausing sales preserves restore."""
    return (os.getenv("VERCEL") == "1" and os.getenv("VERCEL_ENV") == "production"
            and os.getenv("VERCEL_TARGET_ENV", "production") == "production"
            and os.getenv(f"VAYAD_{store.upper()}_LIVE_VERIFICATION") == "1")
