"""Only a verified active subscription can reach paid operations."""
from unittest.mock import MagicMock

import pytest
from fastapi.testclient import TestClient
from starlette.datastructures import State

from services.api import auth
from services.api.main import app
from services.api.tests.test_domain_security import _keys, token


def test_requested_session_must_not_fall_back_to_anonymous_capabilities(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("VAYAD_BROWSER_TEST", raising=False)
    monkeypatch.setattr(auth, "verify", lambda *_: None)
    client = TestClient(app, base_url="https://localhost")
    assert client.get("/api/v1/capabilities").json()["premium_designs"] is False
    for credentials in ({"Authorization": "Bearer test"}, {"X-Vayad-Workspace": "personal"},
                        {"Authorization": "Bearer test", "X-Vayad-Workspace": "personal"}):
        response = client.get("/api/v1/capabilities", headers=credentials)
        assert response.status_code == 401 and "premium_designs" not in response.json()


@pytest.mark.parametrize("endpoint", ["quote", "invoice-totals"])
def test_calculations_require_a_verified_account_but_no_plan(
    endpoint: str, monkeypatch: pytest.MonkeyPatch,
) -> None:
    client = TestClient(app, base_url="https://127.0.0.1")
    path = "/api/v1/draft/" + endpoint
    item = {"quantity": "2", "unit_price": "1.25"}
    if endpoint == "invoice-totals":
        item["description"] = "Consultation"
    body = {"currency": "PHP", "items": [item]}
    monkeypatch.setenv("VERCEL_ENV", "production")
    monkeypatch.setenv("VAYAD_BROWSER_TEST", "1")
    monkeypatch.setenv("VAYAD_DEMO_FIXTURES", "1")
    assert client.post(path, json=body).status_code == 401
    monkeypatch.setattr(auth, "verify", lambda *_: auth.VerifiedPrincipal("buyer", "personal:buyer", False, role="owner"))
    result = client.post(path, json=body, headers={"Authorization": "Bearer test", "X-Vayad-Workspace": "personal"})
    assert result.status_code == 200 and result.json()["subtotal"] == "2.50"


@pytest.mark.parametrize("suffix", ["preview", "sample.pdf"])
def test_template_fixtures_cannot_be_downloaded_in_production(
    suffix: str, monkeypatch: pytest.MonkeyPatch,
) -> None:
    client = TestClient(app, base_url="https://localhost")
    path = "/api/v1/templates/VAY-001/" + suffix
    monkeypatch.delenv("VAYAD_DEMO_FIXTURES", raising=False)
    assert client.get(path).status_code == 404
    monkeypatch.setenv("VAYAD_DEMO_FIXTURES", "1")
    monkeypatch.setenv("VERCEL_ENV", "production")
    assert client.get(path).status_code == 404


@pytest.mark.parametrize("method,path", [
    ("get", "/api/v1/automation/example-rule"),
    ("get", "/api/v1/automation/group-collection/template"),
    ("post", "/api/v1/automation/simulate"),
    ("post", "/api/v1/automation/preview"),
    ("post", "/api/v1/designs/generate"),
    ("get", "/api/v1/personal/summary"),
    ("get", "/api/v1/personal/drafts/11111111-1111-4111-8111-111111111111"),
    ("get", "/api/v1/mail/connections"),
    ("post", "/api/v1/assistant/propose"),
])
def test_required_plan_denies_free_before_processing(
    method: str, path: str, monkeypatch: pytest.MonkeyPatch,
) -> None:
    client = TestClient(app, base_url="https://localhost")
    monkeypatch.delenv("VAYAD_DEMO_FIXTURES", raising=False)
    monkeypatch.setattr(auth, "verify", lambda *_: auth.VerifiedPrincipal("buyer", "personal:buyer", False, role="owner"))
    body: dict[str, str] | None = {} if method == "post" else None
    response = client.request(method, path, json=body, headers={
        "Authorization": "Bearer test", "X-Vayad-Workspace": "personal", "X-Plan": "annual",
    })
    assert response.status_code == 403
    assert client.request(method, path, json=body).status_code == 401


def test_only_live_membership_can_grant_a_subscription(monkeypatch: pytest.MonkeyPatch) -> None:
    private, config = _keys()
    connect = MagicMock()
    monkeypatch.setattr(auth, "HTTPSConnection", connect)
    resolver = auth.SupabaseMembershipResolver("fixture.supabase.co", "sb_publishable_test")
    reply = connect.return_value.getresponse.return_value.__enter__.return_value
    reply.headers.get_content_type.return_value = "application/json"
    reply.status = 200
    reply.read.side_effect = [b'["owner",true]', b'["owner",false]', b'["owner","true"]']
    access = token(private, app_metadata={"premium": True}, user_metadata={"plan": "annual"})
    active = auth.verify(access, "personal", config, resolver)
    assert active and active.premium
    expired = auth.verify(access, "personal", config, resolver)
    assert expired and not expired.premium
    with pytest.raises(auth.MembershipUnavailable):
        auth.verify(access, "personal", config, resolver)


@pytest.mark.parametrize("status,payload,expected_calls,granted", [
    (404, b'{"code":"PGRST202"}', 2, True),
    (404, b'{"code":"other"}', 1, False),
    (403, b'{"code":"PGRST202"}', 1, False),
    (200, b'null', 1, False),
])
def test_unmigrated_identity_can_only_allow_free_personal_access(
    monkeypatch: pytest.MonkeyPatch, status: int, payload: bytes, expected_calls: int, granted: bool,
) -> None:
    private, config = _keys()
    connect = MagicMock()
    monkeypatch.setattr(auth, "HTTPSConnection", connect)
    resolver = auth.SupabaseMembershipResolver("fixture.supabase.co", "sb_publishable_test")
    replies = [MagicMock(), MagicMock()]
    connect.side_effect = replies
    for connection, code, body in zip(replies, (status, 200), (payload, b'"owner"'), strict=True):
        reply = connection.getresponse.return_value.__enter__.return_value
        reply.status = code
        reply.headers.get_content_type.return_value = "application/json"
        reply.read.return_value = body
    if status == 404 and expected_calls == 1:
        with pytest.raises(auth.MembershipUnavailable):
            auth.verify(token(private), "personal", config, resolver)
        assert connect.call_count == 1
        return
    principal = auth.verify(token(private, user_metadata={"plan": "annual"}), "personal", config, resolver)
    assert connect.call_count == expected_calls
    if granted:
        assert principal and principal.role == "owner" and not principal.premium
        assert replies[1].request.call_args.args == ("POST", "/rest/v1/rpc/verify_workspace_identity")
    else:
        assert principal is None


@pytest.mark.parametrize("upstream,payload,expected", [
    (0, b"", 503), (429, b"", 503), (500, b"", 503), (503, b"", 503),
    (200, b"not json", 503), (200, b"{}", 503), (200, b'["owner","true"]', 503),
    (200, b'["owner",true]' + b" " * 200, 503),
    (200, b"null", 401), (401, b"", 401), (403, b"", 401),
])
def test_capability_check_separates_unconfirmed_session_from_rejection(
    monkeypatch: pytest.MonkeyPatch, upstream: int, payload: bytes, expected: int,
) -> None:
    private, config = _keys()
    connect = MagicMock()
    monkeypatch.setattr(auth, "HTTPSConnection", connect)
    resolver = auth.SupabaseMembershipResolver("fixture.supabase.co", "sb_publishable_test")
    monkeypatch.setattr(app, "state", State({"jwt_config": config, "membership_resolver": resolver}))
    if upstream:
        reply = connect.return_value.getresponse.return_value.__enter__.return_value
        reply.status = upstream
        reply.headers.get_content_type.return_value = "application/json"
        reply.read.return_value = payload
    else:
        connect.side_effect = TimeoutError
    headers = {"Authorization": "Bearer " + token(private), "X-Vayad-Workspace": "personal"}
    client = TestClient(app, base_url="https://localhost")
    response = client.get("/api/v1/capabilities", headers=headers)
    assert response.status_code == expected
    assert "premium_designs" not in response.json()
    assert "fixture" not in response.text
    body = {"currency": "PHP", "items": [{"description": "Test", "quantity": "2", "unit_price": "1.25"}]}
    totals = client.post("/api/v1/draft/invoice-totals", headers=headers, json=body)
    assert totals.status_code == expected and "total" not in totals.json()
    for path in ("/api/v1/automation/group-collection/template", "/api/v1/personal/summary",
                 "/api/v1/personal/drafts/11111111-1111-4111-8111-111111111111",
                 "/api/v1/mail/connections", "/api/v1/automation/group-collection/workflows"):
        private_response = client.get(path, headers=headers)
        assert private_response.status_code == expected, path
        if expected == 503:
            assert private_response.headers["retry-after"] == "15"
    catalog = client.get("/api/v1/templates", headers=headers)
    assert catalog.status_code == 200 and not any(item["can_apply"] for item in catalog.json()["templates"])
