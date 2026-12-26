"""Authoritative draft calculations."""
from datetime import date, datetime
from decimal import ROUND_HALF_UP, Decimal
from typing import Annotated, Literal, Self

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    Strict,
    StringConstraints,
    field_validator,
    model_validator,
)

from .market_data import MINOR_UNITS

Quantity = Annotated[str, StringConstraints(pattern=r"^(0|[1-9][0-9]{0,5})(\.[0-9]{1,3})?$")]
# The same nine digits as Price in invoicing.py and valid_items in the database.
Money = Annotated[str, StringConstraints(pattern=r"^(0|[1-9][0-9]{0,8})(\.[0-9]{1,4})?$")]
# JSON carries ISO-8601 strings; accept them for dates while every other field stays strict.
IsoDate = Annotated[date, Strict(False)]
IsoDateTime = Annotated[datetime, Strict(False)]


def supported_currency(code: str) -> str:
    if code not in MINOR_UNITS:
        raise ValueError("Draft pricing requires a currency with defined minor units")
    return code


MarketCurrency = Annotated[str, StringConstraints(pattern=r"^[A-Z]{3}$"),
                           AfterValidator(supported_currency)]


def quantum(currency: str) -> Decimal:
    return Decimal(1).scaleb(-MINOR_UNITS[currency])


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, frozen=True)


class ApiErrorDetail(StrictModel):
    detail: str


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
    currency: MarketCurrency
    items: Annotated[list[Line], Field(min_length=1, max_length=50)]

    @model_validator(mode="after")
    def price_precision(self) -> Self:
        unit = quantum(self.currency)
        if any((price := Decimal(item.unit_price)) != price.quantize(unit) for item in self.items):
            raise ValueError("Unit price exceeds the currency's minor-unit precision")
        return self


class QuoteResult(StrictModel):
    currency: MarketCurrency
    line_totals: list[str]
    subtotal: str
    kind: Literal["provisional"]


def calculate(draft: DraftQuote) -> QuoteResult:
    unit = quantum(draft.currency)
    totals = [(Decimal(item.quantity) * Decimal(item.unit_price)).quantize(
        unit, rounding=ROUND_HALF_UP) for item in draft.items]
    return QuoteResult(currency=draft.currency, line_totals=[str(x) for x in totals],
                       subtotal=str(sum(totals, Decimal(0).quantize(unit))), kind="provisional")
