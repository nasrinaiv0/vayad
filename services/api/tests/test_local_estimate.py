"""Check the authoritative invoice service against an independent integer implementation."""
import json
import subprocess
from pathlib import Path

from pydantic import ValidationError

from services.api.invoicing import InvoiceDraftInput, TotalsError, compute_totals
from services.api.market_data import MINOR_UNITS


def test_integer_reference_matches_the_decimal_engine() -> None:
    checks: list[dict[str, object]] = []
    expected: list[object] = []

    def check(currency: str, items: list[dict[str, object]]) -> None:
        draft = {"currency": currency, "items": items}
        checks.append({"input": draft, "digits": MINOR_UNITS.get(currency)})
        try:
            expected.append(compute_totals(InvoiceDraftInput.model_validate(draft)).model_dump())
        except (ValidationError, TotalsError):
            expected.append(None)

    line: dict[str, object] = {"description": "Work", "quantity": "0.125", "unit_price": "4",
                              "tax_percent": "7.25", "discount_percent": "3.15", "unit": "h",
                              "tax_inclusive": False}
    for currency, digits in MINOR_UNITS.items():
        one_minor = "0." + "0" * (digits - 1) + "1" if digits else "1"
        check(currency, [line, {**line, "tax_inclusive": True},
                         {**line, "unit_price": one_minor, "quantity": "0.5"},
                         {**line, "quantity": "3.333", "discount_percent": "0", "discount_amount": one_minor}])
        check(currency, [{**line, "quantity": "999999.999", "unit_price": "999999999"}])
    for rate in ("100", "100.00", "0.01", "0", "12.12"):
        for amount in ("1.23", "0.01", "0", "999999999.99"):
            check("PHP", [{**line, "unit_price": amount, "discount_percent": rate, "tax_percent": rate,
                           "tax_inclusive": inclusive} for inclusive in (True, False)])
    for field, values in (
        ("unit_price", ["-1", "01", "1e10", "1.001", "1.2300", "1000000000", "NaN", ""]),
        ("quantity", ["0", "0.000", "-1", "1000000", "1.0001"]),
        ("discount_percent", ["100.01", "-0.01", "0.001"]), ("tax_percent", ["NaN", "101"]),
        ("discount_amount", ["0.01", "4.0001", "10"]), ("unit", ["a" * 17, "a\tb"]),
    ):
        for value in values:
            check("USD", [{**line, field: value}])
    check("USD", [{**line, "discount_amount": "0.51", "discount_percent": "0"}])
    check("USD", [line] * 101)
    check("USD", [])
    check("XXX", [line])
    program = """
import {readFileSync} from 'node:fs';
import {referenceTotals} from './apps/web/tests/referenceTotals.ts';
const checks=JSON.parse(readFileSync(0,'utf8'));
console.log(JSON.stringify(checks.map(({input,digits})=>referenceTotals(input,digits))));
"""
    actual = json.loads(subprocess.run(
        ["node", "--input-type=module", "-e", program], cwd=Path(__file__).resolve().parents[3],
        text=True, input=json.dumps(checks), capture_output=True, check=True, timeout=30,
    ).stdout)
    for case, want, got in zip(checks, expected, actual, strict=True):
        assert got == want, case
