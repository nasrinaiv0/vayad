"""Exhaustive catalog and entitlement boundary tests using trusted test principals."""
from collections import Counter
from decimal import Decimal
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from services.api.auth import VerifiedPrincipal, principal
from services.api.main import app
from services.api.pdf_document import Orientation
from services.api.templates import (
    AVAILABLE,
    InvoiceDraft,
    fictional_draft,
    make_preview,
    render_pdf,
)

client = TestClient(app, base_url="http://localhost")
BASE = "/api/v1/templates"
FREE = {1}
LEGACY = {2, 4, 7, 10, 12, 17, 18, 23, 90}
PREMIUM = LEGACY | {3, 5, 6, 9, 13, 14, 16, 19, 20, 26, 36, 43, 56, 65, 66, 68, 70, 76, 86, 96}


@pytest.fixture(autouse=True)
def reset_identity(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("VAYAD_DEMO_FIXTURES", "1")
    app.dependency_overrides.clear()


def identity(paid: bool) -> None:
    app.dependency_overrides[principal] = lambda: VerifiedPrincipal(
        subject="fictional-test", workspace="fictional-workspace", premium=paid
    )


def test_catalog_exact_ids_and_untrusted_headers() -> None:
    response = client.get(BASE, headers={"X-Premium": "true", "X-User-Id": "admin"})
    assert response.status_code == 200
    data = response.json()
    assert data["future_count"] == 70
    assert Counter(t["tier"] for t in data["templates"]) == {"free": 1, "premium": 29}
    assert {int(t["id"][4:]) for t in data["templates"] if t["tier"] == "free"} == FREE
    assert {int(t["id"][4:]) for t in data["templates"] if t["tier"] == "premium"} == PREMIUM
    assert not any(t["can_apply"] for t in data["templates"])
    assert client.post(BASE + "/VAY-006/apply?premium=true",
                       headers={"X-Premium": "true"}, json={}).status_code == 401


@pytest.mark.parametrize("paid", [False, True])
def test_all_100_ids_apply_policy(paid: bool) -> None:
    identity(paid)
    catalog = client.get(BASE).json()["templates"]
    assert {int(t["id"][4:]) for t in catalog if t["can_apply"]} == (FREE | PREMIUM if paid else FREE)
    for n in range(1, 101):
        expected = 200 if n in FREE or (paid and n in PREMIUM) else 403 if n in PREMIUM else 404
        assert client.post(f"{BASE}/VAY-{n:03}/apply", json={}).status_code == expected
        if n not in FREE | PREMIUM:
            assert client.get(f"{BASE}/VAY-{n:03}/preview").status_code == 404


def test_historic_manifest_does_not_grant_new_free_exports() -> None:
    draft = fictional_draft().model_dump()
    identity(False)
    for number in LEGACY:
        path = f"{BASE}/VAY-{number:03}"
        assert client.post(path + "/apply", json={}).status_code == 403
        assert client.get(path + "/sample.pdf").status_code == 403
        assert client.post(path + "/draft.pdf", headers={"X-Premium": "true"}, json=draft).status_code == 403
    identity(True)
    assert client.post(BASE + "/VAY-090/draft.pdf", json=draft).status_code == 200


def test_identity_and_private_pdf_guards() -> None:
    draft = fictional_draft().model_dump()
    for n in [1, 6]:
        assert client.post(f"{BASE}/VAY-{n:03}/draft.pdf", json=draft).status_code == 401
    assert client.get(BASE + "/VAY-006/sample.pdf").status_code == 401
    identity(False)
    assert client.get(BASE + "/VAY-006/sample.pdf").status_code == 403
    assert client.post(BASE + "/VAY-006/draft.pdf", json=draft).status_code == 403
    assert client.post(BASE + "/VAY-008/draft.pdf", json=draft).status_code == 404
    identity(True)
    assert client.post(BASE + "/VAY-008/draft.pdf", json=draft).status_code == 404
    response = client.post(BASE + "/VAY-006/draft.pdf", json=draft)
    assert response.status_code == 200
    assert response.headers["content-type"] == "application/pdf"
    assert "no-store" in response.headers["cache-control"]
    assert response.content.startswith(b"%PDF-")
    assert client.post(BASE + "/VAY-001/draft.pdf", json={**draft, "premium": True}).status_code == 422


def test_exact_calculation_and_markup() -> None:
    d = InvoiceDraft.model_validate({
        "seller": "<b>Literal & name</b>", "client": "Example",
        "reference": "DRAFT-01", "currency": "PHP", "tax_basis_points": 1200,
        "items": [{"description": "Item <img src='http://example.invalid/a'>",
                   "quantity": "0.125", "unit_price": "0.12"},
                  {"description": "Second", "quantity": "3", "unit_price": "0.10"}],
    })
    result = make_preview(AVAILABLE["VAY-001"], d, "portrait", None)
    assert result.line_totals == ["0.02", "0.30"]
    assert Decimal(result.subtotal) == Decimal("0.32")
    assert result.tax == "0.04"
    assert result.total == "0.36"
    assert render_pdf(result).startswith(b"%PDF-")


@pytest.mark.parametrize(("currency", "price", "tax", "total"), [
    ("JPY", "1", "0", "1"),
    ("KWD", "1.234", "0.148", "1.382"),
    ("CLF", "1.2345", "0.1481", "1.3826"),
])
def test_market_currency_pdf_uses_expected_precision(
    currency: str, price: str, tax: str, total: str,
) -> None:
    identity(False)
    payload = fictional_draft().model_dump() | {
        "currency": currency,
        "tax_basis_points": 1200,
        "items": [{"description": "Example line", "quantity": "1", "unit_price": price}],
    }
    preview = make_preview(AVAILABLE["VAY-001"], InvoiceDraft.model_validate(payload), "portrait", None)
    assert (preview.subtotal, preview.tax, preview.total) == (price, tax, total)
    response = client.post(BASE + "/VAY-001/draft.pdf", json=payload)
    assert response.status_code == 200 and response.content.startswith(b"%PDF-")
    payload["items"][0]["unit_price"] = "1.12345"
    assert client.post(BASE + "/VAY-001/draft.pdf", json=payload).status_code == 422


@pytest.mark.parametrize("orientation", ["portrait", "landscape"])
def test_all_active_pdf_layouts(orientation: str) -> None:
    for template_id in AVAILABLE:
        response = client.get(f"{BASE}/{template_id}/preview?orientation={orientation}")
        assert response.status_code == 200
    identity(True)
    for template_id in AVAILABLE:
        response = client.get(f"{BASE}/{template_id}/sample.pdf?orientation={orientation}")
        assert response.status_code == 200
        assert response.content.startswith(b"%PDF-")
        assert len(response.content) < 1000000


def test_many_lines_and_invalid_values() -> None:
    identity(False)
    draft = fictional_draft().model_dump()
    draft["items"] = [{"description": "Long line " * 12,
                       "quantity": "999999.999", "unit_price": "9999999.99"}] * 50
    result = client.post(BASE + "/VAY-001/draft.pdf?orientation=landscape", json=draft)
    assert result.status_code == 200
    assert result.content.startswith(b"%PDF-")
    assert client.get(BASE + "/VAY-001/preview?orientation=other").status_code == 422


def test_render_evidence() -> None:
    out = Path("artifacts/templates")
    out.mkdir(parents=True, exist_ok=True)
    for template_id in ["VAY-001", "VAY-003", "VAY-006", "VAY-014", "VAY-019"]:
        for orientation in ["portrait", "landscape"]:
            kind: Orientation = "portrait" if orientation == "portrait" else "landscape"
            data = make_preview(AVAILABLE[template_id], fictional_draft(), kind, None)
            (out / f"{template_id}-{orientation}.pdf").write_bytes(render_pdf(data))
