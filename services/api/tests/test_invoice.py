from decimal import ROUND_HALF_UP, Decimal
from itertools import product

import pytest
from fastapi.testclient import TestClient

from services.api.invoicing import InvoiceDraftInput, TotalsError, compute_totals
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


def test_fixed_discount_and_inclusive_tax_through_invoice_api() -> None:
    response = client.post("/api/v1/draft/invoice-totals", json={
        "currency": "PHP",
        "items": [
            {"description": "Service", "quantity": "2", "unit_price": "56.00",
             "discount_amount": "11.20", "tax_percent": "12", "tax_inclusive": True},
            {"description": "Supplies", "quantity": "1", "unit_price": "10.00",
             "discount_amount": "2.00", "tax_percent": "12"},
        ],
    })
    assert response.status_code == 200
    assert response.json() == {
        "currency": "PHP",
        "lines": [
            {"gross": "112.00", "discount": "11.20", "net": "90.00", "tax": "10.80", "total": "100.80"},
            {"gross": "10.00", "discount": "2.00", "net": "8.00", "tax": "0.96", "total": "8.96"},
        ],
        "subtotal": "122.00", "discount_total": "13.20", "taxable_total": "98.00",
        "tax_total": "11.76", "total": "109.76", "kind": "provisional",
    }


@pytest.mark.parametrize(("currency", "amount", "percent"), [
    ("PHP", "1.01", "0"), ("PHP", "0.01", "1"), ("JPY", "0.01", "0"),
])
def test_fixed_discounts_cannot_exceed_line_or_mix_modes(
    currency: str, amount: str, percent: str,
) -> None:
    draft = InvoiceDraftInput.model_validate({"currency": currency, "items": [
        {"description": "Fixture", "quantity": "1", "unit_price": "1",
         "discount_amount": amount, "discount_percent": percent},
    ]})
    with pytest.raises(TotalsError, match="Invalid fixed"):
        compute_totals(draft)


def test_invoice_rounding_and_tax_invariants_across_currencies() -> None:
    values = product(
        ("PHP", "USD", "EUR", "JPY"), ("0.125", "1", "2.005"), ("1", "7", "101"),
        ("0", "1", "100"), ("0", "12.12", "100"), (False, True),
    )
    for currency, quantity, price, discount, tax, inclusive in values:
        draft = InvoiceDraftInput.model_validate({"currency": currency, "items": [
            {"description": "Fixture", "quantity": quantity, "unit_price": price,
             "discount_percent": discount, "tax_percent": tax, "tax_inclusive": inclusive},
        ]})
        totals = compute_totals(draft)
        line = totals.lines[0]
        gross, reduction, net, tax_amount, total = map(
            Decimal, (line.gross, line.discount, line.net, line.tax, line.total),
        )
        quantum = Decimal("1" if currency == "JPY" else "0.01")
        assert gross == (Decimal(quantity) * Decimal(price)).quantize(quantum, rounding=ROUND_HALF_UP)
        assert 0 <= reduction <= gross
        assert 0 <= tax_amount <= total
        assert total == net + tax_amount
        assert total == gross - reduction + (0 if inclusive else tax_amount)
        assert Decimal(totals.total) == total
