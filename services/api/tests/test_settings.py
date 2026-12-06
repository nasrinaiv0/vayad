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
