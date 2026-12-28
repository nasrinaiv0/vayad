"""The single guest export is separate from every account and premium API."""
from contextlib import contextmanager
from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from services.api import public_pages
from services.api.main import app

client = TestClient(app, base_url="http://localhost")
REVIEW = "/api/v1/guest/review"
PDF = "/api/v1/guest/invoice.pdf"
LINE = {"description": "Paper", "quantity": "2", "unit_price": "125.50"}
INVOICE = {"sender": "Sender", "client": "Client", "number": "A-9", "issue_date": "2028-02-28",
           "payment_terms_days": 7, "currency": "PHP", "items": [LINE]}


@pytest.fixture(autouse=True)
def isolated(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(public_pages, "door", public_pages.Door())
    monkeypatch.delenv("VAYAD_COMPLETE_DRAFTS_ENABLED", raising=False)
    monkeypatch.delenv("VAYAD_DEMO_FIXTURES", raising=False)


def test_review_calculates_real_dates_and_precise_cash_without_an_account() -> None:
    result = client.post(REVIEW, json={**INVOICE, "tax_percent": "12"})
    assert result.status_code == 200
    assert result.headers["cache-control"] == "no-store"
    summary = result.json()
    assert summary["due_date"] == "2028-03-06"
    assert summary["totals"]["subtotal"] == "251.00"
    assert summary["totals"]["tax_total"] == "30.12"
    assert summary["totals"]["total"] == "281.12"
    assert "Sender" not in result.text and "Paper" not in result.text
    assert client.post("/api/v1/draft/invoice-totals", json={}).status_code == 401
    assert client.post("/api/v1/templates/VAY-001/draft.pdf", json={}).status_code == 401


@pytest.mark.parametrize("change", [
    {"sender": "   "}, {"number": ""}, {"client": "private\nclient"}, {"currency": "XXX"},
    {"issue_date": "9999-12-31"}, {"issue_date": 42}, {"payment_terms_days": False},
    {"items": []}, {"items": [LINE] * 11}, {"items": [{**LINE, "quantity": "0"}]},
    {"items": [{**LINE, "unit_price": 12.34}]}, {"currency": "JPY"}, {"tax_percent": "100.1"},
    {"template": "VAY-002"}, {"presentation": {"design": "premium"}}, {"workspace": "private"},
    {"items": [{**LINE, "total": "1"}]}, {"logo_png": "private"}, {"payment_methods": []},
])
def test_invalid_guest_input_cannot_render_or_claim(change: dict[str, Any]) -> None:
    data = {**INVOICE, **change}
    for path, body in ((REVIEW, data), (PDF, {"guest_id": str(uuid4()), "invoice": data})):
        response = client.post(path, json=body)
        assert response.status_code == 422
        assert "private" not in response.text and "Paper" not in response.text


def test_guest_has_no_authenticated_fallback_and_no_unguarded_pdf() -> None:
    data = {"guest_id": str(uuid4()), "invoice": INVOICE}
    for header in ({"authorization": "Bearer rejected"}, {"x-vayad-workspace": "personal"}):
        assert client.post(REVIEW, json=INVOICE, headers=header).status_code == 403
        assert client.post(PDF, json=data, headers=header).status_code == 403
    for visitor in (None, "short", "00000000-0000-0000-0000-000000000000"):
        assert client.post(PDF, json={**data, "guest_id": visitor}).status_code == 422
    assert client.post(PDF, json=data).status_code == 503
    assert client.post(PDF, json={**data, "invoice": {**INVOICE, "extra": "a" * 16400}}).status_code == 413
    assert client.post(REVIEW, content="anything").status_code == 415


def test_public_paths_have_concurrency_and_request_limits(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(public_pages, "A_MINUTE", 1)
    assert client.post(REVIEW, json=INVOICE).status_code == 200
    response = client.post(PDF, json={"guest_id": str(uuid4()), "invoice": INVOICE})
    assert response.status_code == 429 and response.headers["retry-after"] == "60"


def test_download_is_standard_retryable_and_records_only_fingerprints(monkeypatch: pytest.MonkeyPatch) -> None:
    from services.api import guest_invoice as guest

    receipts: dict[bytes, bytes] = {}

    class Claim:
        def execute(self, sql: str, params: tuple[bytes, bytes]) -> Any:
            assert "vayad_private.claim_guest_pdf" in sql
            key, document = params
            assert len(key) == len(document) == 32
            self.answer = receipts.setdefault(key, document) == document
            return self

        def fetchone(self) -> tuple[bool]:
            return (self.answer,)

    @contextmanager
    def database(url: str) -> Any:
        assert url == "fixture"
        yield Claim()

    monkeypatch.setattr(guest, "configured_database_url", lambda: "fixture")
    monkeypatch.setattr(guest, "draft_database", database)
    data = {"guest_id": str(uuid4()), "invoice": INVOICE}
    response = client.post(PDF, json=data)
    assert response.status_code == 200 and response.content.startswith(b"%PDF-")
    assert response.headers["content-type"] == "application/pdf"
    assert response.headers["content-disposition"] == 'attachment; filename="invoice-A-9.pdf"'
    assert response.headers["cache-control"] == "no-store"
    assert len(receipts) == 1
    assert client.post(PDF, json=data).content == response.content
    assert client.post(PDF, json={**data, "invoice": {**INVOICE, "number": "A-10"}}).status_code == 409
    assert client.post(PDF, json={**data, "guest_id": str(uuid4())}).status_code == 200
    assert len(receipts) == len(set(receipts.values())) == 2
