"""What every client still owes one person, from saved estimates and the payments they recorded."""
from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends
from pydantic import ConfigDict, Field, TypeAdapter

from .auth import require_subscription
from .client_profiles import Today
from .domain import ApiErrorDetail, StrictModel
from .draft_persistence import _actor
from .invoicing import money
from .personal_drafts import PersonalOwner, storage

LISTED = 50  # the clients shown; the totals always cover everyone

router = APIRouter(prefix="/api/v1/personal/receivables", dependencies=[Depends(require_subscription)], responses={
    401: {"model": ApiErrorDetail, "description": "A verified bearer session is required"},
    403: {"model": ApiErrorDetail, "description": "An active personal plan and required MFA are required"},
    503: {"model": ApiErrorDetail, "description": "Complete draft storage is unavailable"},
})


class OwedMoney(StrictModel):
    currency: str
    due: str
    overdue: str
    due_count: int
    overdue_count: int


class OwingClient(StrictModel):
    """A client can appear once for each currency. Without a name, they are not in the directory."""

    id: UUID | None
    name: str | None
    currency: str
    due: str
    overdue: str


class Receivables(StrictModel):
    money: list[OwedMoney]
    clients: Annotated[list[OwingClient], Field(max_length=LISTED)]


class _Open(StrictModel):
    model_config = ConfigDict(strict=False)

    client_id: UUID | None
    client_name: str | None
    due_date: date
    currency: str
    balance: Decimal


_ROWS = TypeAdapter(list[_Open])


def _sums(rows: list[_Open], today: date) -> tuple[str, str]:
    """The same rule as the client page: an estimate is overdue from the day after its due date."""
    late = sum((row.balance for row in rows if today > row.due_date), Decimal(0))
    waiting = sum((row.balance for row in rows if today <= row.due_date), Decimal(0))
    return str(money(waiting, rows[0].currency)), str(money(late, rows[0].currency))


def summarise(rows: list[_Open], today: date) -> Receivables:
    totals = []
    for currency in dict.fromkeys(row.currency for row in rows):
        own = [row for row in rows if row.currency == currency]
        due, overdue = _sums(own, today)
        late = sum(today > row.due_date for row in own)
        totals.append(OwedMoney(currency=currency, due=due, overdue=overdue, due_count=len(own) - late, overdue_count=late))
    groups: dict[tuple[UUID | None, str], list[_Open]] = {}
    for row in rows:
        groups.setdefault((row.client_id, row.currency), []).append(row)
    # People with something overdue come first. Amounts in different currencies are never compared.
    ordered = sorted(groups.values(), key=lambda own: all(today <= row.due_date for row in own))
    clients = []
    for own in ordered[:LISTED]:
        due, overdue = _sums(own, today)
        clients.append(OwingClient(id=own[0].client_id, name=own[0].client_name, currency=own[0].currency, due=due, overdue=overdue))
    return Receivables(money=totals, clients=clients)


@router.get("", operation_id="readReceivables")
def read(today: Today, actor: PersonalOwner) -> Receivables:
    with storage() as db:
        row = db.execute("select vayad_private.read_open_estimates(%s, %s, %s)", _actor(actor)).fetchone()
    return summarise(_ROWS.validate_python(row[0] if row else []), today)
