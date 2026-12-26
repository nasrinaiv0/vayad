"""Which clients agreed to reminders over an app, and which plans Vayad may send by itself.

The person sees every text the way the client will read it, and turns it on for exactly that. The client's own yes is
taken on their page (message_choice.py). Sending happens on a schedule (message_runner.py).
"""
from __future__ import annotations

from collections.abc import Mapping
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Annotated, Literal, get_args
from uuid import UUID, uuid4

from fastapi import APIRouter, HTTPException
from pydantic import AwareDatetime, Field, StringConstraints

from .auth import VerifiedPrincipal
from .channels import Channel, Provider, Way, way_of
from .channels.accounts import MessageSetup, fingerprint, message_setup
from .channels.semaphore import PHILIPPINES
from .channels.words import WORDING, Facts, Problem, Step, problem, reminder, sms_parts, text_for
from .client_profiles import Database, _one
from .domain import StrictModel
from .draft_persistence import _actor
from .message_connections import ERRORS, OFF, PATH, SavedAccount, Subscribed, saved_accounts
from .personal_drafts import PersonalOwner, storage

router = APIRouter(prefix=PATH, responses=ERRORS)

Standing = Literal["agreed", "off", "connect", "reconnect", "waiting", "country", "phone", "abroad", "stopped", "ask", "asked"]
"""agreed: Vayad may write to this client. off: switched off for everyone. connect, reconnect and waiting: about the
business's own account. country, phone and abroad: about the client's number. ask: no page was sent. asked: no answer yet."""
Result = Literal["claimed", "accepted", "unknown", "refused"]
Why = Standing | Problem | Literal["other_app", "past", "new"]
"""other_app: this app has no official way. past: its day is over. new: the client agreed after the person turned this on."""


class Agreement(StrictModel):
    id: UUID
    channel: Way
    state: Literal["asked", "waiting", "agreed", "stopped"]
    asked_at: AwareDatetime
    agreed_at: AwareDatetime | None
    stopped_at: AwareDatetime | None
    current: bool


class ClientWay(StrictModel):
    way: Way
    state: Standing
    since: AwareDatetime | None = Field(description="When the client agreed, stopped or was asked.")
    link: str | None = Field(description="The client's own page. The same one for saying yes and for stopping. None once they stopped.")


class ClientWays(StrictModel):
    client: str
    business: str
    ways: list[ClientWay]


class PlannedSend(StrictModel):
    position: int
    send_on: date
    channel: Channel
    text: str = Field(description="What the client reads, with what is owed today.")
    by: Literal["vayad", "you"]
    why: Why | None = Field(description="Why the person sends this one themselves.")
    sms_parts: int | None = Field(description="How many text messages the network counts. The business pays for each.")
    open: bool = Field(description="False once it was sent or skipped.")
    result: Result | None
    result_at: AwareDatetime | None


class Sending(StrictModel):
    """One plan the way it would go out, and whether the person turned that on."""

    plan_id: UUID
    client_id: UUID | None
    client: str | None
    label: str
    amount: str
    state: Literal["off", "on", "changed"] = Field(description="changed: something is different from what was approved, so nothing goes out until it is approved again.")
    approved_at: AwareDatetime | None
    seen: str = Field(description="Send this back to approve exactly what is shown here.")
    messages: list[PlannedSend]


class Approval(StrictModel):
    seen: Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{64}$")]
    positions: Annotated[list[Annotated[int, Field(ge=1, le=12)]], Field(min_length=1, max_length=12)]


class _Client(StrictModel):
    client: str
    phone: str
    opted_out: bool
    business: str
    ways: list[Agreement]


class _On(StrictModel):
    approved_at: AwareDatetime
    positions: list[int]
    current: bool


class _Done(StrictModel):
    position: int
    channel: Channel
    status: Result
    reason: str | None
    at: AwareDatetime


class _Page(StrictModel):
    facts: Facts
    seen: str
    balance: Decimal
    status: Literal["active", "paused", "finished"]
    opted_out: bool
    ways: list[Agreement]
    reachable: dict[str, Provider]
    on: _On | None
    results: list[_Done]
    open: list[int]


def standing(way: Way, account: SavedAccount | None, agreement: Agreement | None, *, setup: MessageSetup | None, phone: str, opted_out: bool) -> Standing:
    """The first thing that stands in the way, from Vayad's own switch to the client's answer."""
    on = setup.on if setup is not None else ()
    if not any(way_of(provider) == way for provider in on) or (account is not None and account.provider not in on):
        return "off"
    if account is None:
        return "connect"
    if account.refused or account.waiting:
        return "reconnect" if account.refused else "waiting"
    if phone.startswith("+91"):
        return "country"
    if way in ("sms", "whatsapp") and not phone:
        return "phone"
    if account.provider == "semaphore" and not PHILIPPINES.fullmatch(phone):
        return "abroad"
    if opted_out or (agreement is not None and agreement.state == "stopped"):
        return "stopped"
    if agreement is None or not agreement.current:
        return "ask"
    return "agreed" if agreement.state == "agreed" else "asked"


def _client(db: Database, actor: VerifiedPrincipal, client_id: UUID, setup: MessageSetup | None) -> tuple[ClientWays, _Client]:
    found = _one(db, "select vayad_private.read_message_client(%s, %s, %s, %s)", (*_actor(actor), client_id))
    if found is None:
        raise HTTPException(404, "This client is no longer here")
    client = _Client.model_validate(found, strict=False)
    accounts = {account.channel: account for account in saved_accounts(db, actor)}
    known = {agreement.channel: agreement for agreement in client.ways}
    ways = []
    for way in get_args(Way):
        agreement = known.get(way)
        state = standing(way, accounts.get(way), agreement, setup=setup, phone=client.phone, opted_out=client.opted_out)
        shown = agreement if agreement is not None and agreement.current else None
        page = shown if shown is not None and shown.state != "stopped" else None  # after a stop it could only be used to say yes for them
        ways.append(ClientWay(
            way=way, state=state, since=None if shown is None else {"agreed": shown.agreed_at, "stopped": shown.stopped_at}.get(shown.state, shown.asked_at),
            link=f"{setup.origin}/#reminders/{setup.page_token(page.id)}" if setup is not None and page is not None else None))
    return ClientWays(client=client.client, business=client.business, ways=ways), client


@router.get("/clients/{client_id}", operation_id="readClientMessageWays")
def read_client(client_id: UUID, actor: PersonalOwner) -> ClientWays:
    with storage() as db:
        return _client(db, actor, client_id, message_setup())[0]


NOT_ASKED: dict[str, tuple[int, str]] = {
    "missing": (404, "This client is no longer here"),
    "account": (409, "Connect this app first"),
    "business": (409, "Add your business name first, so your client knows who is asking"),
    "phone": (409, "Add this client’s phone number first"),
    "country": (409, "Automatic reminders aren’t possible for this country. You can still send them yourself"),
    "abroad": (409, "Semaphore only reaches phone numbers in the Philippines"),
    "stopped": (409, "This client stopped these reminders. Only they can start them again"),
}


@router.post("/clients/{client_id}/{way}", operation_id="askClientForReminders", dependencies=Subscribed)
def ask_client(client_id: UUID, way: Way, actor: PersonalOwner) -> ClientWays:
    """Makes the client's page. The person sends its link themselves, and nothing goes out until the client says yes there."""
    setup = message_setup()
    if setup is None or not any(way_of(provider) == way for provider in setup.on):
        raise HTTPException(503, OFF)
    page = uuid4()
    with storage() as db:
        before, _ = _client(db, actor, client_id, setup)
        state = next(one.state for one in before.ways if one.way == way)
        if state == "abroad":
            raise HTTPException(*NOT_ASKED["abroad"])
        row = db.execute("select answer, id from vayad_private.ask_message_client(%s, %s, %s, %s, %s, %s, %s)",
                         (*_actor(actor), client_id, way, page, fingerprint(setup.page_token(page)))).fetchone()
        answer = str(row[0]) if row is not None else "missing"
        if answer != "saved":
            raise HTTPException(*NOT_ASKED[answer])
        return _client(db, actor, client_id, setup)[0]


# ---- One plan ----

def _why(step: Step, page: _Page, accounts: Mapping[Way, SavedAccount], setup: MessageSetup | None) -> Why | None:
    """Why the person sends this one themselves, or None when Vayad can."""
    way = next((one for one in get_args(Way) if one == step.channel), None)
    if way is None:
        return "other_app"
    agreement = next((one for one in page.ways if one.channel == way), None)
    state = standing(way, accounts.get(way), agreement, setup=setup, phone=page.facts.phone or "", opted_out=page.opted_out)
    if state != "agreed":
        return state
    provider = page.reachable.get(way)  # the database has the last word on who may be reached
    if provider is None:
        return "asked"
    if step.send_on < datetime.now(UTC).date() - timedelta(days=1):
        return "past"
    wrong = problem(provider, step.words, page.facts)
    return "new" if wrong is None and page.on is not None and page.on.current and step.position not in page.on.positions else wrong


def _sending(db: Database, actor: VerifiedPrincipal, plan_id: UUID, setup: MessageSetup | None) -> Sending:
    found = _one(db, "select vayad_private.read_message_sending(%s, %s, %s, %s, %s)", (*_actor(actor), plan_id, WORDING))
    if found is None:
        raise HTTPException(404, "These reminders are no longer here")
    page = _Page.model_validate(found, strict=False)
    facts, accounts = page.facts, {account.channel: account for account in saved_accounts(db, actor)}
    done = {result.position: result for result in page.results}
    messages = []
    for step in facts.steps:
        account, result = facts.accounts.get(step.channel), done.get(step.position)
        why = _why(step, page, accounts, setup)
        # What waits for a yes is shown exactly the way it would go out, just like what already has one.
        exact = why in (None, "new")
        text = text_for(account.provider, step.words, facts, page.balance) if account is not None and exact else reminder(step.words, facts, page.balance)
        messages.append(PlannedSend(
            position=step.position, send_on=step.send_on, channel=step.channel, text=text, by="vayad" if why is None else "you", why=why,
            sms_parts=sms_parts(text) if step.channel == "sms" and exact else None, open=step.position in page.open,
            result=None if result is None else result.status, result_at=None if result is None else result.at))
    return Sending(
        plan_id=plan_id, client_id=UUID(facts.client_id) if facts.client_id else None, client=facts.client, label=facts.label, amount=facts.amount(page.balance),
        state="off" if page.on is None else "on" if page.on.current else "changed", approved_at=None if page.on is None else page.on.approved_at, seen=page.seen, messages=messages)


CHANGED = "This changed. Check it again"


@router.get("/plans/{plan_id}", operation_id="readMessageSending")
def read_plan(plan_id: UUID, actor: PersonalOwner) -> Sending:
    """Every text the way the client will read it, and who sends it."""
    with storage() as db:
        return _sending(db, actor, plan_id, message_setup())


@router.post("/plans/{plan_id}", operation_id="approveMessageSending", dependencies=Subscribed)
def approve(plan_id: UUID, body: Approval, actor: PersonalOwner) -> Sending:
    """Turns "Send for me" on for exactly what was shown. Anything that changed since then is shown again first."""
    setup = message_setup()
    if setup is None or not setup.on:
        raise HTTPException(503, OFF)
    with storage() as db:
        now = _sending(db, actor, plan_id, setup)
        possible = {message.position for message in now.messages if message.why in (None, "new") and message.open and message.result is None}
        if now.seen != body.seen or not set(body.positions) <= possible:
            raise HTTPException(409, CHANGED)
        answer = _one(db, "select vayad_private.approve_message_sending(%s, %s, %s, %s, %s, %s::int[], %s)",
                      (*_actor(actor), plan_id, bytes.fromhex(body.seen), sorted(set(body.positions)), WORDING))
        if answer != "on":
            raise HTTPException(*((404, "These reminders have finished or were removed") if answer == "missing" else (409, CHANGED)))
        return _sending(db, actor, plan_id, setup)


@router.post("/plans/{plan_id}/stop", operation_id="stopMessageSending")
def stop(plan_id: UUID, actor: PersonalOwner) -> Sending:
    """The reminders stay planned, and the person sends them."""
    with storage() as db:
        if not _one(db, "select vayad_private.stop_message_sending(%s, %s, %s, %s)", (*_actor(actor), plan_id)):
            raise HTTPException(404, "These reminders are no longer here")
        return _sending(db, actor, plan_id, message_setup())
