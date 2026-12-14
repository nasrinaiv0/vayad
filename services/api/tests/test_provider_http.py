from http.client import BadStatusLine
from unittest.mock import MagicMock, Mock, patch
from uuid import UUID

import pytest

from services.api import provider_http
from services.api.mail import Ambiguous, GmailAdapter, OutlookAdapter, _http_result
from services.api.mail_oauth import PROVIDERS
from services.api.mail_tokens import MAX_TOKEN_RESPONSE_BYTES
from services.api.maya import MAYA_SANDBOX_PAYMENTS, MayaCheckoutRegistration, MayaSandbox
from services.api.payments import MAX_EVENT_BYTES

MAYA = MAYA_SANDBOX_PAYMENTS + "/98200000-0000-4000-8000-000000000001"


@pytest.fixture
def connection(monkeypatch: pytest.MonkeyPatch) -> tuple[Mock, MagicMock]:
    http = MagicMock()
    factory = Mock(return_value=http)
    monkeypatch.setattr(provider_http, "HTTPSConnection", factory)
    return factory, http


@pytest.mark.parametrize("provider", ["gmail", "outlook"])
def test_token_exchange_connects_only_to_fixed_tls_endpoint(
    connection: tuple[Mock, MagicMock], provider: str,
) -> None:
    factory, http = connection
    response = http.getresponse.return_value.__enter__.return_value
    response.status, response.read.return_value = 200, b'{"synthetic":"value"}'
    response.length = len(response.read.return_value)
    transport = provider_http.ProviderHttpTransport()
    url = PROVIDERS[provider][1]
    headers = {"Content-Type": "application/x-www-form-urlencoded"}
    status, outward_headers, payload = transport.post(url, headers=headers, body=b"code=synthetic")
    assert (status, outward_headers, payload) == (200, {}, b'{"synthetic":"value"}')
    assert factory.call_args.kwargs["context"].check_hostname
    assert factory.call_args.kwargs["timeout"] == provider_http.TIMEOUT_SECONDS
    assert http.request.call_args.args[0] == "POST"
    assert http.request.call_args.kwargs["headers"] == headers
    assert response.read.call_args.args == (MAX_TOKEN_RESPONSE_BYTES + 1,)
    http.close.assert_called_once()


@pytest.mark.parametrize("url", [
    "http://oauth2.googleapis.com/token",
    "https://oauth2.googleapis.com/token?redirect=https://other.example",
    "https://oauth2.googleapis.com.evil.example/token",
    "https://oauth2.googleapis.com:443/token",
    "https://oauth2.googleapis.com@other.example/token",
])
def test_unregistered_endpoint_does_not_connect(connection: tuple[Mock, MagicMock], url: str) -> None:
    factory, _ = connection
    transport = provider_http.ProviderHttpTransport()
    with pytest.raises(OSError, match="approved provider"):
        transport.post(url, headers={}, body=b"secret=synthetic")
    factory.assert_not_called()


def test_sandbox_inquiry_does_not_redirect_or_return_headers(
    connection: tuple[Mock, MagicMock],
) -> None:
    factory, http = connection
    result = http.getresponse.return_value.__enter__.return_value
    result.status = 302
    transport = provider_http.ProviderHttpTransport()
    assert transport.get(MAYA, headers={"Authorization": "Basic synthetic"}) == (302, b"")
    assert factory.call_args.args == ("pg-sandbox.paymaya.com",)
    http.request.assert_called_once_with(
        "GET", "/payments/v1/payments/98200000-0000-4000-8000-000000000001",
        body=None, headers={"Authorization": "Basic synthetic"},
    )
    result.read.assert_not_called()
    assert factory.call_count == 1
    with pytest.raises(OSError, match="approved provider"):
        transport.get(MAYA.replace("pg-sandbox.", "pg."), headers={})
    assert factory.call_count == 1


def test_oversize_and_malformed_mail_acknowledgment_are_ambiguous(
    connection: tuple[Mock, MagicMock],
) -> None:
    factory, http = connection
    response = http.getresponse.return_value.__enter__.return_value
    response.status = 200
    response.length = None
    response.read.return_value = b"x" * (provider_http.MAX_MAIL_RESPONSE_BYTES + 1)
    transport = provider_http.ProviderHttpTransport()
    endpoint = GmailAdapter.endpoint
    assert _http_result(transport, endpoint, "synthetic", b"{}", expected_status=200,
                        returns_id=True) == Ambiguous("transport outcome unknown")
    response.read.side_effect = BadStatusLine("private provider error")
    assert _http_result(transport, endpoint, "synthetic", b"{}", expected_status=200,
                        returns_id=True) == Ambiguous("transport outcome unknown")
    assert factory.call_count == 2
    assert response.read.call_count == 2


def test_retry_after_is_returned_without_the_provider_body(connection: tuple[Mock, MagicMock]) -> None:
    _, http = connection
    response = http.getresponse.return_value.__enter__.return_value
    response.status = 429
    response.getheader.return_value = "120"
    result = provider_http.ProviderHttpTransport().post(
        OutlookAdapter.endpoint, headers={}, body=b"{}",
    )
    assert result == (429, {"Retry-After": "120"}, b"")
    response.read.assert_not_called()


def test_maya_adapter_confirms_a_matching_checkout_through_checked_transport(
    connection: tuple[Mock, MagicMock],
) -> None:
    _, http = connection
    response = http.getresponse.return_value.__enter__.return_value
    response.status = 200
    payment_id = UUID("98200000-0000-4000-8000-000000000001")
    response.read.return_value = (
        b'{"id":"98200000-0000-4000-8000-000000000001","isPaid":true,'
        b'"status":"PAYMENT_SUCCESS","amount":"2.22","currency":"PHP",'
        b'"requestReferenceNumber":"synthetic","updatedAt":"2026-12-08T10:00:00Z"}'
    )
    response.length = len(response.read.return_value)
    maya = MayaSandbox(merchant_id="sandbox", merchant_secret="synthetic_key",
                       checkouts={payment_id: MayaCheckoutRegistration("synthetic", "a" * 64, 222)},
                       transport=provider_http.ProviderHttpTransport())
    verified = maya.confirm(b'{"id":"98200000-0000-4000-8000-000000000001","amount":"1.00"}')
    assert (verified.payment_id, verified.amount_minor) == (str(payment_id), 222)
    assert response.read.call_args.args == (MAX_EVENT_BYTES + 1,)



def test_truncated_provider_body_cannot_establish_delivery(
    connection: tuple[Mock, MagicMock],
) -> None:
    _, http = connection
    response = http.getresponse.return_value.__enter__.return_value
    response.status = 200
    response.read.return_value = b'{"id":"synthetic"}'
    response.length = len(response.read.return_value) + 8
    transport = provider_http.ProviderHttpTransport()
    result = _http_result(transport, GmailAdapter.endpoint, "synthetic", b"{}", expected_status=200,
                          returns_id=True)
    assert result == Ambiguous("transport outcome unknown")



def test_unreadable_mail_acknowledgment_stays_ambiguous(
    connection: tuple[Mock, MagicMock],
) -> None:
    _, http = connection
    response = http.getresponse.return_value.__enter__.return_value
    response.status, response.length, response.read.return_value = 200, 2, b"{}"
    transport = provider_http.ProviderHttpTransport()
    with patch("services.api.mail.json.loads", side_effect=RecursionError):
        result = _http_result(transport, GmailAdapter.endpoint, "synthetic", b"{}", expected_status=200,
                              returns_id=True)
    assert isinstance(result, Ambiguous)

    response.status = 303
    result = _http_result(transport, GmailAdapter.endpoint, "synthetic", b"{}", expected_status=200,
                          returns_id=True)
    assert isinstance(result, Ambiguous)
    assert http.request.call_count == 2
