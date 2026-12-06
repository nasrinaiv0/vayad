from fastapi.testclient import TestClient

from services.api.main import app

client = TestClient(app, base_url="http://localhost")


def test_exact_rounding_and_no_persistence() -> None:
    body = {
        "currency": "PHP",
        "items": [
            {"quantity": "0.125", "unit_price": "0.12"},
            {"quantity": "3", "unit_price": "0.10"},
        ],
    }
    response = client.post("/api/v1/draft/quote", json=body)
    assert response.status_code == 200
    assert response.json() == {
        "currency": "PHP",
        "line_totals": ["0.02", "0.30"],
        "subtotal": "0.32",
        "kind": "provisional",
    }
    assert response.headers["cache-control"] == "no-store"
    assert client.get("/api/v1/invoices").status_code == 404


def test_strict_payload_and_bounded_values() -> None:
    valid: dict[str, object] = {"currency": "PHP", "items": [{"quantity": "1", "unit_price": "5.00"}]}
    invalid_cases: list[dict[str, object]] = [
        {"currency": "JPY"},
        {"items": []},
        {"items": [{"quantity": 1, "unit_price": "5.00"}]},
        {"items": [{"quantity": "0", "unit_price": "5.00"}]},
        {"items": [{"quantity": "1e3", "unit_price": "5.00"}]},
        {"items": [{"quantity": "1", "unit_price": "5.001"}]},
        {"items": [{"quantity": "1", "unit_price": "-1"}]},
        {"items": [{"quantity": "1000000", "unit_price": "1"}]},
        {"items": [{"quantity": "1", "unit_price": "1"}] * 51},
        {"client_name": "Never accept PII"},
    ]
    for changes in invalid_cases:
        assert client.post("/api/v1/draft/quote", json=valid | changes).status_code == 422


def test_denied_hosts_and_large_body() -> None:
    assert TestClient(app, base_url="http://evil.example").get("/api/v1/health").status_code == 400
    assert client.post("/api/v1/draft/quote", content=b"x" * 16385,
                       headers={"content-type": "application/json"}).status_code == 413


def test_health() -> None:
    response = client.get("/api/v1/health")
    assert response.status_code == 200
    assert response.json()["mode"] == "draft-only"
    assert response.headers["x-content-type-options"] == "nosniff"
