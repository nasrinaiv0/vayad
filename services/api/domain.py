"""Authoritative draft calculations."""
from datetime import date, datetime
from decimal import ROUND_HALF_UP, Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, Strict, StringConstraints, field_validator

Currency = Literal["PHP", "USD", "EUR"]
Quantity = Annotated[str, StringConstraints(pattern=r"^(0|[1-9][0-9]{0,5})(\.[0-9]{1,3})?$")]
Money = Annotated[str, StringConstraints(pattern=r"^(0|[1-9][0-9]{0,6})(\.[0-9]{1,2})?$")]
CENT = Decimal("0.01")
# JSON carries ISO-8601 strings; accept them for dates while every other field stays strict.
IsoDate = Annotated[date, Strict(False)]
IsoDateTime = Annotated[datetime, Strict(False)]


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, frozen=True)


class Line(StrictModel):
    quantity: Quantity
    unit_price: Money

    @field_validator("quantity")
    @classmethod
    def positive(cls, value: str) -> str:
        if Decimal(value) <= 0:
            raise ValueError("Quantity must be positive")
        return value


class DraftQuote(StrictModel):
    currency: Currency
    items: Annotated[list[Line], Field(min_length=1, max_length=50)]


class QuoteResult(StrictModel):
    currency: Currency
    line_totals: list[str]
    subtotal: str
    kind: Literal["provisional"]


def calculate(draft: DraftQuote) -> QuoteResult:
    totals = [(Decimal(item.quantity) * Decimal(item.unit_price)).quantize(
        CENT, rounding=ROUND_HALF_UP) for item in draft.items]
    return QuoteResult(currency=draft.currency, line_totals=[str(x) for x in totals],
                       subtotal=str(sum(totals, Decimal("0.00"))), kind="provisional")
