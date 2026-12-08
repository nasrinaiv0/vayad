"""Complete draft print contract and exact monetary projection."""
import base64
import json
import random
import re
from collections.abc import Iterator
from io import BytesIO
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from services.api.auth import VerifiedPrincipal, principal
from services.api.draft_snapshots import DraftContent
from services.api.main import app
from services.api.templates import AVAILABLE, complete_document

URL = "/api/v1/templates/VAY-001/draft.pdf"


def draft() -> dict[str, object]:
    return {
        "client_name": "Đặng & Söhne",
        "payment_terms_days": 30,
        "draft_number": "EST-22",
        "reference": "REF-42",
        "sender": {"name": "Ñandú Studio", "address": "First street\nSecond floor"},
        "customer": {"name": "Đặng & Söhne", "tax_id": "SYNTHETIC-12"},
        "payment_instructions": "Use the reference above.",
        "custom_fields": {"Project": "<b>Проект</b>"},
        "invoice": {
            "currency": "PHP", "issue_date": "2026-12-01", "due_date": "2026-12-31",
            "terms": "Net 30", "notes": "Internal review",
            "items": [
                {"description": "Λογότυπο", "unit": "hr", "quantity": "2", "unit_price": "112",
                 "discount_amount": "112", "tax_percent": "12", "tax_inclusive": True},
                {"description": "Document", "quantity": "2", "unit_price": "62.50",
                 "discount_percent": "20", "tax_percent": "12"},
            ],
        },
    }


def test_complete_projection_uses_shared_exact_totals_and_issued_state_is_absent() -> None:
    content = DraftContent.model_validate_json(json.dumps(draft()))
    result = complete_document(AVAILABLE["VAY-001"], content, "portrait")
    assert result.rows == [
        ("Λογότυπο\nUnit: hr\nTax included at 12%", "2", "112", "112.00", "12.00", "112.00"),
        ("Document\nTax at 12%", "2", "62.50", "25.00", "12.00", "112.00"),
    ]
    assert result.totals == [
        ("Subtotal", "PHP 349.00"), ("Discounts", "PHP 137.00"), ("Before tax", "PHP 200.00"),
        ("Tax", "PHP 24.00"), ("Draft total", "PHP 224.00"),
    ]
    assert ("Payment instructions", "Use the reference above.") in result.sections
    assert ("Project", "<b>Проект</b>") in result.sections


@pytest.fixture
def client() -> Iterator[TestClient]:
    with TestClient(app, base_url="https://localhost") as test_client:
        yield test_client
    app.dependency_overrides.pop(principal, None)


def actor(premium: bool = False) -> None:
    app.dependency_overrides[principal] = lambda: VerifiedPrincipal(
        subject="fictional-test", workspace="personal:fictional-test", premium=premium,
        role="owner",
    )


def test_complete_pdf_is_private_and_rejects_caller_totals(client: TestClient) -> None:
    assert client.post(URL, json=draft()).status_code == 401
    actor()
    assert client.post(URL.replace("VAY-001", "VAY-006"), json=draft(),
                       headers={"X-Premium": "true"}).status_code == 403
    assert client.post(URL, json={**draft(), "totals": {"total": "0.01"}}).status_code == 422
    result = client.post(URL, json=draft())
    assert result.status_code == 200
    assert result.headers["content-type"] == "application/pdf"
    assert result.headers["content-disposition"] == 'attachment; filename="vayad-draft.pdf"'
    assert "no-store" in result.headers["cache-control"]
    assert result.content.startswith(b"%PDF") and b"/ToUnicode" in result.content


def test_unsupported_script_rejects_export_without_returning_partial_pdf(client: TestClient) -> None:
    actor()
    result = client.post(URL, json={**draft(), "client_name": "漢字", "customer": None})
    assert result.status_code == 422
    assert "browser print" in result.json()["detail"]
    assert "漢字" not in result.text


@pytest.mark.parametrize("orientation", ["portrait", "landscape"])
def test_50_line_complete_export_spans_pages(client: TestClient, orientation: str) -> None:
    actor()
    content = draft()
    invoice = content["invoice"]
    assert isinstance(invoice, dict)
    invoice["items"] = [
        {"description": f"Αθήνα - line {number:02} " + "description " * 12,
         "quantity": "1", "unit_price": "32.05"}
        for number in range(1, 51)
    ]
    result = client.post(URL, params={"orientation": orientation}, json=content)
    assert result.status_code == 200
    assert len(re.findall(rb"/Type /Page\b", result.content)) > 1
    assert len(result.content) < 512_000
    output = Path("artifacts/templates")
    output.mkdir(parents=True, exist_ok=True)
    (output / f"complete-draft-{orientation}.pdf").write_bytes(result.content)


def test_large_prepared_logo_is_embedded_on_the_existing_export_endpoint(client: TestClient) -> None:
    actor()
    png = BytesIO()
    Image.frombytes("RGB", (80, 80), random.Random(42).randbytes(80 * 80 * 3)).save(png, "PNG")
    large = {**draft(), "presentation": {
        "sender_label": "Vayad synthetic",
        "logo_png": "data:image/png;base64," + base64.b64encode(png.getvalue()).decode(),
    }}
    assert len(json.dumps(large).encode()) > 16_384
    response = client.post(URL, json=large)
    assert response.status_code == 200
    assert b"/Subtype /Image" in response.content
    assert client.post("/api/v1/draft/quote", json=large).status_code == 413
