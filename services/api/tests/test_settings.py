from fastapi.testclient import TestClient

from services.api.main import app


def test_settings_status_reports_runtime_capabilities_without_connection_data() -> None:
    client = TestClient(app, base_url="http://localhost")
    capabilities = client.get("/api/v1/capabilities").json()
    response = client.get("/api/v1/settings/status", headers={
        "Authorization": "Bearer unverified",
        "X-Vayad-Workspace": "other-workspace",
    })

    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    assert response.json() == {
        "capabilities": capabilities,
        "automation_mode": "preview-only",
        "providers": [
            {"id": "gmail", "kind": "email", "connection_available": False},
            {"id": "outlook", "kind": "email", "connection_available": False},
            {"id": "paymongo", "kind": "payment", "connection_available": False},
            {"id": "maya", "kind": "payment", "connection_available": False},
        ],
    }


def test_market_review_and_policy_drafts_do_not_enable_regulated_actions() -> None:
    client = TestClient(app, base_url="http://localhost")
    markets = client.get("/api/v1/settings/markets").json()
    assert markets == [{"region": "PH", "name": "Philippines", "stage": "under-review",
                        "tax_issuance": False, "payment_collection": False}]
    for key in ("terms-of-service", "privacy-policy", "retention"):
        response = client.get(f"/api/v1/settings/policies/{key}")
        assert response.status_code == 200
        policy = response.json()
        assert policy["status"] == "review-draft" and policy["version"] == "2026-12-07-review.2"
        assert all(section["body"] for section in policy["sections"])
    assert client.get("/api/v1/settings/policies/unsupported").status_code == 422
