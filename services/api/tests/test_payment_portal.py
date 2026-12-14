import json
from contextlib import nullcontext
from datetime import UTC, datetime
from unittest.mock import Mock
from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from starlette.datastructures import State

from services.api import auth, payment_portal
from services.api.main import app
from services.api.tests.test_domain_security import WORKSPACE_ID, _keys, token

INVOICE_ID = "70000000-0000-4000-8000-000000000001"
REQUEST_ID = "70000000-0000-4000-8000-000000000002"
LINK = f"/api/v1/payment-portal/invoices/{INVOICE_ID}/link"
LOOKUP = "/api/v1/payment-portal/lookup"


@pytest.fixture
def api(monkeypatch: pytest.MonkeyPatch) -> tuple[TestClient, dict[str, str], Mock]:
    private, jwt_config = _keys()
    resolver = Mock(spec=auth.MembershipResolver)
    resolver.resolve.return_value = "owner"
    monkeypatch.setattr(app, "state", State({"jwt_config": jwt_config, "membership_resolver": resolver}))
    monkeypatch.setenv("VERCEL_ENV", "development")
    monkeypatch.setenv("VAYAD_PAYMENT_PORTAL_ENABLED", "1")
    monkeypatch.setenv("VAYAD_PAYMENT_PORTAL_DATABASE_URL", "postgresql://vayad_portal_login@db.example/vayad")
    monkeypatch.setenv("VAYAD_PAYMENT_PORTAL_ORIGIN", "https://portal.example")
    monkeypatch.setenv("VAYAD_PAYMENT_PORTAL_KEY", "aa" * 32)
    connect = Mock(return_value=nullcontext(Mock()))
    monkeypatch.setattr(payment_portal, "portal_database", connect)
    return TestClient(app, base_url="https://localhost"), {
        "Authorization": "Bearer " + token(private), "X-Vayad-Workspace": WORKSPACE_ID,
    }, connect


def test_unauthorized_or_production_requests_cannot_reach_portal_database(
    api: tuple[TestClient, dict[str, str], Mock], monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, headers, connect = api
    body = {"request_id": REQUEST_ID}
    assert client.post(LINK, json=body).status_code == 401
    assert client.post(LINK, json=body, headers=headers | {"X-Vayad-Workspace": "personal"}).status_code == 403
    monkeypatch.delenv("VERCEL_ENV")
    assert client.post(LOOKUP, json={"token": "a" * 43}).status_code == 503
    monkeypatch.setenv("VERCEL_ENV", "production")
    assert client.post(LINK, json=body, headers=headers).status_code == 503
    assert client.get("/api/v1/capabilities").json()["payment_portal_sandbox"] is False
    assert client.post(LOOKUP, json={"token": "a" * 43}).status_code == 503
    connect.assert_not_called()


def test_link_uses_same_private_fragment_and_hash_across_retries(
    api: tuple[TestClient, dict[str, str], Mock],
) -> None:
    client, headers, connect = api
    db = connect.return_value.enter_result
    db.execute.return_value.fetchone.return_value = (datetime(2027, 1, 1, tzinfo=UTC),)
    assert client.get("/api/v1/capabilities").json()["payment_portal_sandbox"] is True
    assert client.get("/api/v1/capabilities").json()["payments_live"] is False
    response = client.post(LINK, json={"request_id": REQUEST_ID}, headers=headers)
    replay = client.post(LINK, json={"request_id": REQUEST_ID}, headers=headers)
    assert response.status_code == replay.status_code == 200
    assert response.json() == replay.json()
    href = response.json()["url"]
    assert href.startswith("https://portal.example/pay#")
    assert len(href.split("#")[1]) == 43
    assert response.json()["qr_modules"]
    sql, values = db.execute.call_args.args
    assert "create_invoice_portal_link" in sql
    assert len(values[-1]) == 64 and href.split("#")[1] not in str(values)
    assert values[0] == UUID(WORKSPACE_ID) and values[3] == "aal1"
    assert values[4:6] == (UUID(INVOICE_ID), UUID(REQUEST_ID))


def test_public_lookup_discloses_minimal_invoice_balance(
    api: tuple[TestClient, dict[str, str], Mock],
) -> None:
    client, _, connect = api
    db = connect.return_value.enter_result
    projection = {
        "business_name": "Synthetic workspace", "invoice_number": "INV-1", "currency": "PHP",
        "due_date": "2026-12-31", "outstanding_minor": "1200", "expires_at": "2027-01-01T00:00:00Z",
    }
    db.execute.return_value.fetchone.return_value = (
        json.dumps({"status": "available", "invoice": projection}),
    )
    response = client.post(LOOKUP, json={"token": "a" * 43})
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    assert response.headers["x-robots-tag"] == "noindex, nofollow"
    assert set(response.json()) == {
        "business_name", "invoice_number", "currency", "due_date", "outstanding_minor", "expires_at",
    }
    assert response.json()["outstanding_minor"] == "1200"
    _, args = db.execute.call_args.args
    assert args[0] != "a" * 43 and len(args[0]) == 64
    db.execute.return_value.fetchone.return_value = ('{"status":"missing"}',)
    assert client.post(LOOKUP, json={"token": "a" * 43}).status_code == 404



def test_revocation_uses_verified_workspace_and_does_not_return_capability(
    api: tuple[TestClient, dict[str, str], Mock],
) -> None:
    client, headers, connect = api
    endpoint = f"{LINK}/{REQUEST_ID}"
    assert client.delete(endpoint).status_code == 401
    authorized = client.delete(endpoint, headers=headers)
    assert authorized.status_code == 204 and authorized.content == b""
    statement, values = connect.return_value.enter_result.execute.call_args.args
    assert "revoke_invoice_portal_link" in statement
    assert values[0] == UUID(WORKSPACE_ID) and values[4:6] == (UUID(INVOICE_ID), UUID(REQUEST_ID))



def test_invalid_qr_origin_fails_before_storage(
    api: tuple[TestClient, dict[str, str], Mock], monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, headers, connect = api
    hostname = ".".join(["a" * 60] * 5)
    monkeypatch.setenv("VAYAD_PAYMENT_PORTAL_ORIGIN", f"https://{hostname}")
    assert client.post(LINK, json={"request_id": REQUEST_ID}, headers=headers).status_code == 503
    connect.assert_not_called()



@pytest.mark.parametrize(("status", "http_status", "retry"), [
    ("limited", 429, "60"), ("missing", 404, None),
])
def test_lookup_rejections_finish_transaction_and_return_retry_hint(
    api: tuple[TestClient, dict[str, str], Mock], status: str, http_status: int, retry: str | None,
) -> None:
    client, _, connect = api
    transaction = Mock()
    db = Mock()
    db.execute.return_value.fetchone.return_value = (json.dumps({"status": status}),)
    transaction.__enter__ = Mock(return_value=db)
    transaction.__exit__ = Mock(return_value=False)
    connect.return_value = transaction
    response = client.post(LOOKUP, json={"token": "a" * 43})
    assert response.status_code == http_status
    assert response.headers.get("retry-after") == retry
    transaction.__exit__.assert_called_once_with(None, None, None)
