"""One client's page: their saved estimates, the payments the person recorded, and their default design.

"Collected" is what the account's owner typed in. No payment provider confirms it, and the page says so.
"""
from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from psycopg import Connection, DatabaseError
from psycopg.types.json import Jsonb
from pydantic import AwareDatetime, ConfigDict, Field, StringConstraints, model_validator

from .auth import VerifiedPrincipal, require_subscription
from .design_backgrounds import MAX_BACKGROUND_CHARS, PreparedBackground
from .designs import TemplateSpec
from .domain import IsoDate, StrictModel
from .draft_persistence import _actor
from .draft_snapshots import ContactValue
from .invoicing import money
from .market_data import MINOR_UNITS
from .personal_drafts import PersonalOwner, storage

CLIENTS_PATH = "/api/v1/personal/clients"
MAX_CLIENT_REQUEST_BYTES = MAX_BACKGROUND_CHARS + 65_536  # a design and its picture
LISTED = 50  # the newest are listed; every estimate is counted and added up
FIRST_DAY = date(2000, 1, 1)

router = APIRouter(prefix=CLIENTS_PATH, dependencies=[Depends(require_subscription)], responses={
    401: {"description": "A verified bearer session is required"},
    403: {"description": "An active personal plan and required MFA are required"},
    404: {"description": "The client or estimate is not in the active account"},
    503: {"description": "Complete draft storage is unavailable"},
})

State = Literal["due", "partly_paid", "overdue", "paid", "archived", "nothing_to_pay"]
Named = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120, pattern=r"^[^\x00-\x1f\x7f]+$")]
Amount = Annotated[str, StringConstraints(pattern=r"^(0|[1-9][0-9]{0,15})([.][0-9]{1,4})?$")]


class ClientDesign(StrictModel):
    """No design means Vayad's standard paper."""

    design: TemplateSpec | None
    background: PreparedBackground | None = None

    @model_validator(mode="after")
    def picture_needs_a_design(self) -> ClientDesign:
        if self.background is not None and self.design is None:
            raise ValueError("A background belongs to a premium design")
        return self


class ClientMoney(StrictModel):
    currency: str
    collected: str
    due: str
    overdue: str


class ClientEstimate(StrictModel):
    id: UUID
    root_id: UUID = Field(description="The first revision. Payments and reminders belong to it, whatever the latest revision is.")
    number: str | None
    issue_date: IsoDate
    due_date: IsoDate
    currency: str
    total: str
    balance: str
    state: State


class ClientEvent(StrictModel):
    kind: Literal["saved", "updated", "payment", "reminder"]
    at: AwareDatetime
    label: str
    currency: str | None = None
    amount: str | None = None
    paid_on: IsoDate | None = None
    payment_id: UUID | None = None


class ClientProfile(StrictModel):
    id: UUID
    name: str
    email: str
    design: ClientDesign | None
    money: list[ClientMoney]
    estimate_count: int
    estimates: Annotated[list[ClientEstimate], Field(max_length=LISTED)]
    activity: Annotated[list[ClientEvent], Field(max_length=LISTED)]


class NamedClientDesign(StrictModel):
    client_name: Named
    client_email: ContactValue = ""
    design: ClientDesign


class NamedClient(StrictModel):
    id: UUID
    name: str
    created: bool


class NewPayment(StrictModel):
    id: Annotated[UUID, Field(strict=False)]
    estimate_id: Annotated[UUID, Field(strict=False)]
    amount: Amount
    paid_on: IsoDate


class _Stored(StrictModel):
    """Rows from this service's own database functions; text dates and IDs are expected there."""

    model_config = ConfigDict(strict=False)


class _Client(_Stored):
    id: UUID
    name: str
    email: str


def invoice_state(total: Decimal, paid: Decimal, due_date: date, archived: bool, today: date) -> State:
    """The one rule for every list. An invoice is overdue from the day after its due date."""
    if archived:
        return "archived"
    if total <= 0:
        return "nothing_to_pay"
    if paid >= total:
        return "paid"
    if today > due_date:
        return "overdue"
    return "partly_paid" if paid > 0 else "due"


class _Estimate(_Stored):
    id: UUID
    root_id: UUID
    number: str | None
    issue_date: date
    due_date: date
    currency: str
    total: Decimal
    paid: Decimal
    saved_at: AwareDatetime
    revisions: int
    archived: bool

    @property
    def label(self) -> str:
        return self.number or "Invoice"

    @property
    def balance(self) -> Decimal:
        return max(self.total - self.paid, Decimal(0))

    def state(self, today: date) -> State:
        return invoice_state(self.total, self.paid, self.due_date, self.archived, today)

    def shown(self, amount: Decimal) -> str:
        return str(money(amount, self.currency))


class _Payment(_Stored):
    id: UUID
    root_id: UUID
    amount: Decimal
    paid_on: date
    recorded_at: AwareDatetime


class _Reminder(_Stored):
    label: str
    sent_at: AwareDatetime


class _Record(_Stored):
    client: _Client
    design: ClientDesign | None
    estimates: list[_Estimate]
    payments: list[_Payment]
    reminders: list[_Reminder]


def persons_day(today: Annotated[date, Query(description="The person's own calendar day")]) -> date:
    """Overdue follows the person's calendar, which is at most a day away from the server's."""
    if abs(today - datetime.now(UTC).date()) > timedelta(days=1):
        raise HTTPException(422, "Check the date on this device")
    return today


Today = Annotated[date, Depends(persons_day)]
Database = Connection[tuple[object, ...]]


def _one(db: Database, sql: str, params: tuple[object, ...]) -> object:
    row = db.execute(sql, params).fetchone()
    if row is None:
        raise DatabaseError("Client records are unavailable")
    return row[0]


def _read(db: Database, principal: VerifiedPrincipal, client_id: UUID) -> _Record:
    found = _one(db, "select vayad_private.read_client_profile(%s, %s, %s, %s)", (*_actor(principal), client_id))
    if found is None:
        raise HTTPException(404, "This client is no longer in your directory")
    return _Record.model_validate(found)


def _money(estimates: list[_Estimate], today: date) -> list[ClientMoney]:
    """Each currency stands alone, in the order it was last used."""
    result = []
    for currency in dict.fromkeys(e.currency for e in estimates):
        own = [e for e in estimates if e.currency == currency]
        late = [e.balance for e in own if e.state(today) == "overdue"]
        waiting = [e.balance for e in own if e.state(today) in ("due", "partly_paid")]
        result.append(ClientMoney(currency=currency, collected=own[0].shown(sum((e.paid for e in own), Decimal(0))),
                                  due=own[0].shown(sum(waiting, Decimal(0))), overdue=own[0].shown(sum(late, Decimal(0)))))
    return result


def _activity(record: _Record) -> list[ClientEvent]:
    by_root = {e.root_id: e for e in record.estimates}
    events = [ClientEvent(kind="updated" if e.revisions > 1 else "saved", at=e.saved_at, label=e.label, currency=e.currency,
                          amount=e.shown(e.total)) for e in record.estimates]
    for payment in record.payments:
        estimate = by_root[payment.root_id]
        events.append(ClientEvent(kind="payment", at=payment.recorded_at, label=estimate.label, currency=estimate.currency,
                                  amount=estimate.shown(payment.amount), paid_on=payment.paid_on, payment_id=payment.id))
    events += [ClientEvent(kind="reminder", at=r.sent_at, label=r.label) for r in record.reminders]
    return sorted(events, key=lambda event: event.at, reverse=True)[:LISTED]


def _profile(record: _Record, today: date) -> ClientProfile:
    return ClientProfile(
        id=record.client.id, name=record.client.name, email=record.client.email, design=record.design,
        money=_money(record.estimates, today), estimate_count=len(record.estimates),
        estimates=[ClientEstimate(id=e.id, root_id=e.root_id, number=e.number, issue_date=e.issue_date, due_date=e.due_date, currency=e.currency,
                                  total=e.shown(e.total), balance=e.shown(e.balance), state=e.state(today))
                   for e in record.estimates[:LISTED]],
        activity=_activity(record))


def _allowed(design: ClientDesign, actor: VerifiedPrincipal) -> Jsonb:
    if design.design is not None and not actor.premium:
        raise HTTPException(403, "Active premium subscription required for the selected design")
    return Jsonb(design.model_dump(mode="json"))


@router.get("/{client_id}", operation_id="getClientProfile")
def read(client_id: UUID, today: Today, actor: PersonalOwner) -> ClientProfile:
    with storage() as db:
        return _profile(_read(db, actor, client_id), today)


@router.post("/design", operation_id="saveNamedClientDesign")
def keep_design(body: NamedClientDesign, actor: PersonalOwner) -> NamedClient:
    """After an estimate is saved, its design becomes that client's. A new name joins the directory."""
    design = _allowed(body.design, actor)
    with storage() as db:
        saved = _one(db, "select vayad_private.save_named_client_design(%s, %s, %s, %s, %s, %s, %s)",
                     (*_actor(actor), uuid4(), body.client_name, body.client_email, design))
    return NamedClient.model_validate(saved, strict=False)


@router.post("/{client_id}/design", operation_id="saveClientDesign", status_code=204)
def change_design(client_id: UUID, body: ClientDesign, actor: PersonalOwner) -> Response:
    design = _allowed(body, actor)
    with storage() as db:
        if not _one(db, "select vayad_private.save_client_design(%s, %s, %s, %s, %s)", (*_actor(actor), client_id, design)):
            raise HTTPException(404, "This client is no longer in your directory")
    return Response(status_code=204)


REFUSED = {
    "missing": (404, "This invoice is no longer available"),
    "stale": (409, "This invoice changed. Review the latest one first."),
    "conflict": (409, "This payment changed. Refresh and try again."),
    "too_much": (409, "That is more than the balance left to pay"),
}


@router.post("/{client_id}/payments", operation_id="recordClientPayment", responses={409: {"description": "The estimate or balance changed"}})
def record(client_id: UUID, body: NewPayment, today: Today, actor: PersonalOwner) -> ClientProfile:
    """Record money the person says they received. Vayad does not collect or confirm it."""
    amount = Decimal(body.amount)
    if amount <= 0 or not FIRST_DAY <= body.paid_on <= today:
        raise HTTPException(422, "Enter an amount above zero and a date up to today")
    with storage() as db:
        estimate = next((e for e in _read(db, actor, client_id).estimates if e.id == body.estimate_id), None)
        if estimate is None:
            raise HTTPException(*REFUSED["missing"])
        if len(body.amount.partition(".")[2]) > MINOR_UNITS[estimate.currency]:
            raise HTTPException(422, f"Use the smallest unit of {estimate.currency}")
        answer = _one(db, "select vayad_private.record_payment(%s, %s, %s, %s, %s, %s, %s)",
                      (*_actor(actor), body.id, body.estimate_id, amount, body.paid_on))
        if answer != "saved":
            raise HTTPException(*REFUSED[str(answer)])
        return _profile(_read(db, actor, client_id), today)


@router.delete("/{client_id}/payments/{payment_id}", operation_id="removeClientPayment")
def remove(client_id: UUID, payment_id: UUID, today: Today, actor: PersonalOwner) -> ClientProfile:
    with storage() as db:
        _one(db, "select vayad_private.remove_payment(%s, %s, %s, %s)", (*_actor(actor), payment_id))
        return _profile(_read(db, actor, client_id), today)
