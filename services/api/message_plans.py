"""Plans for reminders a person sends themselves on WhatsApp, Viber, SMS and other apps.

The service says which message is ready and to whom. The person opens the other app, reads the message and presses send
there, so nothing here is ever reported as sent unless the person says so.
"""
from __future__ import annotations

from collections.abc import Collection, Sequence
from datetime import date, timedelta
from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from psycopg.errors import InvalidParameterValue, ObjectNotInPrerequisiteState
from psycopg.types.json import Jsonb
from pydantic import AfterValidator, AwareDatetime, Field, TypeAdapter

from .auth import VerifiedPrincipal, require_subscription
from .channels import Channel, Provider
from .channels.accounts import message_setup
from .channels.words import WORDING
from .client_profiles import Database, Today, _one
from .domain import ApiErrorDetail, IsoDate, StrictModel
from .draft_persistence import _actor
from .follow_ups import Text, _zone
from .invoicing import money
from .personal_drafts import PersonalOwner, storage

Action = Literal["pause", "continue", "remove"]
MAX_STEPS = 12  # the same as an automation
PATH = "/api/v1/personal/messages"
MAX_PLAN_REQUEST_BYTES = 65_536  # twelve messages of 500 characters in any alphabet

router = APIRouter(prefix=PATH, dependencies=[Depends(require_subscription)], responses={
    401: {"model": ApiErrorDetail, "description": "A verified bearer session is required"},
    403: {"model": ApiErrorDetail, "description": "An active personal plan and required MFA are required"},
    404: {"model": ApiErrorDetail, "description": "The plan or estimate is not in the active account"},
    409: {"model": ApiErrorDetail, "description": "The estimate already has a plan, or nothing is left to pay"},
    503: {"model": ApiErrorDetail, "description": "Complete draft storage is unavailable"},
})


class NewMessage(StrictModel):
    send_on: IsoDate
    channel: Channel
    words: Text = Field(description="What the person writes. The amount, due date and payment details are added when it is sent.")


def _apart(steps: list[NewMessage]) -> list[NewMessage]:
    if len({step.send_on for step in steps}) != len(steps):
        raise ValueError("Send one message a day at most")
    return steps


class NewMessagePlan(StrictModel):
    id: Annotated[UUID, Field(strict=False)]
    estimate_id: Annotated[UUID, Field(strict=False)]
    time_zone: Annotated[str, Field(min_length=1, max_length=64), AfterValidator(_zone)]
    steps: Annotated[list[NewMessage], Field(min_length=1, max_length=MAX_STEPS), AfterValidator(_apart)]
    replaces: Annotated[UUID | None, Field(strict=False)] = Field(
        default=None, description="A plan of the same invoice. The messages it hasn't sent yet are replaced by these.")


class SettledMessage(StrictModel):
    channel: Channel
    sent: bool = Field(description="True when the person says they sent it, false when they skip it.")


class PlannedMessage(StrictModel):
    position: int
    send_on: date
    channel: Channel
    words: str
    status: Literal["planned", "sent", "skipped"]
    settled_at: AwareDatetime | None
    automatic: bool | None = Field(default=None, description="Vayad sends this one by itself, so the person has nothing to do.")
    result: Literal["claimed", "accepted", "unknown", "refused"] | None = Field(
        default=None, description="What the service said when Vayad sent it. Accepted is not the same as delivered.")


class Reach(StrictModel):
    """How this client can be reached. Empty means unknown."""

    id: UUID
    name: str
    email: str
    phone: str
    messenger: str
    instagram: str
    telegram: str
    channel: Channel | Literal[""]
    opted_out: bool


class MessagePlan(StrictModel):
    id: UUID
    estimate_id: UUID
    number: str | None
    client: Reach | None
    currency: str
    balance: str
    due_date: date
    state: Literal["running", "paused", "finished", "paid", "archived", "opted_out"]
    ready: int | None = Field(description="The position of the message that is ready to send now.")
    steps: list[PlannedMessage]


class _Row(StrictModel):
    """One plan from list_message_plans, whose dates and IDs arrive as text."""

    id: UUID
    estimate_id: UUID
    status: Literal["active", "paused", "finished"]
    time_zone: str
    number: str | None
    due_date: date
    currency: str
    balance: Decimal
    archived: bool
    client: Reach | None
    steps: list[PlannedMessage]

    def state(self) -> Literal["running", "paused", "finished", "paid", "archived", "opted_out"]:
        if self.status == "finished":
            return "finished"
        if self.archived:
            return "archived"
        if self.balance <= 0:
            return "paid"
        if self.client is not None and self.client.opted_out:
            return "opted_out"
        return "paused" if self.status == "paused" else "running"

    def ready(self, today: date) -> int | None:
        """Only the newest message whose day has come, so a client never gets two reminders at once."""
        if self.state() != "running":
            return None
        newest = max((step for step in self.steps if step.status == "planned" and step.send_on <= today), key=lambda step: step.position, default=None)
        return None if newest is None or newest.automatic or newest.result == "claimed" else newest.position


class _Sending(StrictModel):
    """What Vayad did or will do with one message, from list_message_sending."""

    plan_id: UUID
    position: int
    wording: str | None
    result: Literal["claimed", "accepted", "unknown", "refused"] | None
    provider: str | None


_ROWS = TypeAdapter(list[_Row])
_SENDING = TypeAdapter(list[_Sending])
LEAVING = (409, "Reminders wait because you asked us to delete your account")
REFUSED = {
    "missing": (404, "This invoice is no longer available"),
    "running": (409, "This invoice already has reminders"),
    "settled": (409, "Nothing is left to pay on this invoice"),
    "full": (409, "You have 200 reminder plans. Remove one before you add another."),
}


def _with_sending(db: Database, actor: VerifiedPrincipal, rows: list[_Row], on: Collection[Provider]) -> list[_Row]:
    """Adds what Vayad sent by itself and what it still will, so nobody sends the same reminder twice."""
    sending = _SENDING.validate_python(_one(db, "select vayad_private.list_message_sending(%s, %s, %s)", _actor(actor)), strict=False)
    found = {(one.plan_id, one.position): one for one in sending}

    def told(plan: UUID, step: PlannedMessage) -> PlannedMessage:
        one = found.get((plan, step.position))
        return step if one is None else step.model_copy(update={"result": one.result, "automatic": one.provider in on and one.wording == WORDING})

    return [row.model_copy(update={"steps": [told(row.id, step) for step in row.steps]}) for row in rows]


def _rows(db: Database, actor: VerifiedPrincipal) -> list[_Row]:
    rows = _ROWS.validate_python(_one(db, "select vayad_private.list_message_plans(%s, %s, %s)", _actor(actor)), strict=False)
    setup = message_setup()
    return rows if setup is None else _with_sending(db, actor, rows, setup.on)


def _plans(db: Database, actor: VerifiedPrincipal, today: date) -> list[MessagePlan]:
    return [MessagePlan(id=row.id, estimate_id=row.estimate_id, number=row.number, client=row.client, currency=row.currency,
                        balance=str(money(row.balance, row.currency)), due_date=row.due_date, state=row.state(), ready=row.ready(today),
                        steps=row.steps) for row in _rows(db, actor)]


def _stored(steps: Sequence[NewMessage]) -> Jsonb:
    return Jsonb([step.model_dump(mode="json") for step in steps])


def _change(db: Database, actor: VerifiedPrincipal, plan_id: UUID, action: Action) -> None:
    try:
        found = _one(db, "select vayad_private.change_message_plan(%s, %s, %s, %s, %s)", (*_actor(actor), plan_id, action))
    except ObjectNotInPrerequisiteState:
        raise HTTPException(*LEAVING) from None
    if not found:
        raise HTTPException(404, "These reminders have finished or were removed")


def _take_over(db: Database, actor: VerifiedPrincipal, body: NewMessagePlan) -> bool:
    """Ends the old plan and says whether it was paused. A plan with sent messages stays in the list as finished."""
    rows = _rows(db, actor)
    if any(row.id == body.id for row in rows):
        return False  # The same request arrived before.
    old = next((row for row in rows if row.id == body.replaces and row.estimate_id == body.estimate_id and row.status != "finished"), None)
    if old is None:
        raise HTTPException(404, "These reminders have finished or were removed")
    planned = [step for step in old.steps if step.status == "planned"]
    if planned and len(planned) < len(old.steps):
        last = planned[-1]
        _one(db, "select vayad_private.settle_message(%s, %s, %s, %s, %s, %s, %s)", (*_actor(actor), old.id, last.position, last.channel, False))
    else:
        _change(db, actor, old.id, "remove")
    return old.status == "paused"


@router.get("", operation_id="listMessagePlans")
def read(today: Today, actor: PersonalOwner) -> list[MessagePlan]:
    with storage() as db:
        return _plans(db, actor, today)


@router.post("", operation_id="startMessagePlan")
def start(body: NewMessagePlan, today: Today, actor: PersonalOwner) -> list[MessagePlan]:
    """Asking twice with the same ID is safe. Taking over another plan happens completely or not at all."""
    if not all(today <= step.send_on <= today + timedelta(days=730) for step in body.steps):
        raise HTTPException(422, "Choose days from today on")
    with storage() as db:
        paused = body.replaces is not None and _take_over(db, actor, body)
        try:
            answer = _one(db, "select vayad_private.start_message_plan(%s, %s, %s, %s, %s, %s, %s)",
                          (*_actor(actor), body.id, body.estimate_id, body.time_zone, _stored(body.steps)))
        except InvalidParameterValue:
            raise HTTPException(422, "Check the time zone and the days") from None
        except ObjectNotInPrerequisiteState:
            raise HTTPException(*LEAVING) from None
        if answer != "saved":
            raise HTTPException(*REFUSED[str(answer)])
        if paused:
            _change(db, actor, body.id, "pause")
        return _plans(db, actor, today)


@router.post("/{plan_id}/steps/{position}", operation_id="settleMessage")
def settle(plan_id: UUID, position: int, body: SettledMessage, today: Today, actor: PersonalOwner) -> list[MessagePlan]:
    """The person says what they did with a message. Older ones that were never sent are closed with it."""
    if not 1 <= position <= MAX_STEPS:
        raise HTTPException(404, "This message is no longer in the plan")
    with storage() as db:
        if not _one(db, "select vayad_private.settle_message(%s, %s, %s, %s, %s, %s, %s)", (*_actor(actor), plan_id, position, body.channel, body.sent)):
            raise HTTPException(404, "This message is no longer in the plan")
        return _plans(db, actor, today)


@router.post("/{plan_id}/{action}", operation_id="changeMessagePlan")
def change(plan_id: UUID, action: Action, today: Today, actor: PersonalOwner) -> list[MessagePlan]:
    with storage() as db:
        _change(db, actor, plan_id, action)
        return _plans(db, actor, today)
