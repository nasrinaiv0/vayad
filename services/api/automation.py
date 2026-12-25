"""Owner-approved invoice collection workflows: grammar, schedule and validation.

The grammar is data, never code: typed facts, fixed operators, bounded size. Each step has a
schedule anchor (due date, issue date or approval) with a day offset and local wall time in
an IANA zone, then IF / ELSE IF / ELSE clauses that select exactly one action.
"""
from __future__ import annotations

import hashlib
import json
from datetime import UTC, date, datetime, time, timedelta
from itertools import pairwise
from typing import Annotated, Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError, available_timezones

from pydantic import Field, StringConstraints, field_validator, model_validator
from pydantic.config import JsonDict

from .channels import Channel
from .domain import StrictModel

MAX_STEPS = 12
MAX_CLAUSES = 6
# Twelve steps with the five standard payment and reply checks, and room for a few more.
MAX_LEAVES = 96
MAX_DEPTH = 4
HARD_SEND_CAP = 10
LocalTime = Annotated[str, StringConstraints(pattern=r"^([01][0-9]|2[0-3]):[0-5][0-9]$")]
Name = Annotated[str, StringConstraints(min_length=1, max_length=80, pattern=r"^[^\x00-\x1f\x7f]+$")]

# ---- Conditions --------------------------------------------------------------------------------

BoolFact = Literal["overdue", "disputed", "extension_requested", "payment_pending",
                   "proof_pending", "recipient_valid", "connection_healthy", "reply_observed",
                   "invoice_issued"]
EnumFact = Literal["payment_status"]
NumberFact = Literal["outstanding_minor", "sends_so_far", "days_past_due"]
PaymentStatusValue = Literal["unpaid", "partially_paid", "paid", "overpaid"]


class IsTrue(StrictModel):
    fact: BoolFact
    equals: bool = True


class StatusIs(StrictModel):
    fact: EnumFact
    any_of: Annotated[list[PaymentStatusValue], Field(min_length=1, max_length=4)]


class Compare(StrictModel):
    fact: NumberFact
    op: Literal["gt", "gte", "lt", "lte", "eq"]
    value: Annotated[int, Field(ge=0, le=10**15)]


class All(StrictModel):
    all: Annotated[list[Condition], Field(min_length=1, max_length=8)]


class AnyOf(StrictModel):
    any: Annotated[list[Condition], Field(min_length=1, max_length=8)]


class Not(StrictModel):
    not_: Annotated[Condition, Field(alias="not")]


Condition = IsTrue | StatusIs | Compare | All | AnyOf | Not
All.model_rebuild()
AnyOf.model_rebuild()
Not.model_rebuild()

Facts = dict[str, bool | int | str]


def evaluate(cond: Condition, facts: Facts) -> bool:
    if isinstance(cond, IsTrue):
        return bool(facts[cond.fact]) is cond.equals
    if isinstance(cond, StatusIs):
        return facts[cond.fact] in cond.any_of
    if isinstance(cond, Compare):
        left = facts[cond.fact]
        assert isinstance(left, int)
        return {"gt": left > cond.value, "gte": left >= cond.value, "lt": left < cond.value,
                "lte": left <= cond.value, "eq": left == cond.value}[cond.op]
    if isinstance(cond, All):
        return all(evaluate(c, facts) for c in cond.all)
    if isinstance(cond, AnyOf):
        return any(evaluate(c, facts) for c in cond.any)
    return not evaluate(cond.not_, facts)


def _measure(cond: Condition, depth: int = 1) -> tuple[int, int]:
    if isinstance(cond, (All, AnyOf)):
        kids = [_measure(c, depth + 1) for c in (cond.all if isinstance(cond, All) else cond.any)]
        return sum(k[0] for k in kids), max(k[1] for k in kids)
    if isinstance(cond, Not):
        return _measure(cond.not_, depth + 1)
    return 1, depth


# ---- Actions and steps ------------------------------------------------------------------------

Action = Literal["send_invoice", "send_reminder", "send_due_notice", "send_final_notice",
                 "notify_owner", "request_review", "record_activity", "stop"]
SEND_ACTIONS = frozenset({"send_invoice", "send_reminder", "send_due_notice", "send_final_notice"})


class Clause(StrictModel):
    when: Condition
    then: Action


class Schedule(StrictModel):
    anchor: Literal["due_date", "issue_date", "approval"]
    offset_days: Annotated[int, Field(ge=-60, le=120)]
    local_time: LocalTime


def _without_default(schema: JsonDict) -> None:
    schema.pop("default", None)


class Step(StrictModel):
    name: Name
    schedule: Schedule
    clauses: list[Clause] = Field(default_factory=list, max_length=MAX_CLAUSES)
    otherwise: Action = "record_activity"
    profile_checkpoint: Literal[7, 30] | None = Field(
        default=None, exclude_if=lambda day: day is None,
    )
    # Left out of the saved form for email, so rules approved before channels keep their digest.
    # The contract says so too: a published default would make the field look always present.
    channel: Channel = Field(default="email", exclude_if=lambda channel: channel == "email",
                             description="Left out for email.",
                             json_schema_extra=_without_default)

    def sends(self) -> bool:
        return self.otherwise in SEND_ACTIONS or any(c.then in SEND_ACTIONS for c in self.clauses)

    @model_validator(mode="after")
    def checkpoint_matches_schedule(self) -> Step:
        if self.profile_checkpoint is not None and (
            self.schedule.anchor != "due_date" or self.schedule.offset_days != self.profile_checkpoint
        ):
            raise ValueError("A profile checkpoint must match its due-date offset")
        return self


class QuietHours(StrictModel):
    start: LocalTime
    end: LocalTime

    @model_validator(mode="after")
    def leaves_delivery_window(self) -> QuietHours:
        if self.start == self.end:
            raise ValueError("Quiet hours must start and end at different times")
        return self


class Policy(StrictModel):
    max_sends: Annotated[int, Field(ge=1, le=HARD_SEND_CAP)] = 5
    min_spacing_hours: Annotated[int, Field(ge=1, le=24 * 14)] = 20
    quiet_hours: QuietHours | None = None
    business_days_only: bool = False
    missed_run_grace_hours: Annotated[int, Field(ge=0, le=72)] = 6
    acknowledge_payment: bool = False
    include_owner_email: bool = True
    include_owner_phone: bool = False
    include_payment_link: bool = True


class RuleDefinition(StrictModel):
    name: Name
    timezone: Annotated[str, StringConstraints(min_length=1, max_length=64)]
    steps: Annotated[list[Step], Field(min_length=1, max_length=MAX_STEPS)]
    policy: Policy = Policy()

    @field_validator("timezone")
    @classmethod
    def iana(cls, value: str) -> str:
        if value not in _ZONES:
            raise ValueError("Unknown IANA time zone")
        try:
            ZoneInfo(value)
        except ZoneInfoNotFoundError as exc:
            raise ValueError("Unknown IANA time zone") from exc
        return value

    @model_validator(mode="after")
    def bounded(self) -> RuleDefinition:
        leaves = 0
        for step in self.steps:
            for clause in step.clauses:
                n, depth = _measure(clause.when)
                leaves += n
                if depth > MAX_DEPTH:
                    raise ValueError("Conditions are nested too deeply")
        if leaves > MAX_LEAVES:
            raise ValueError("Workflow has too many conditions")
        keys = [(s.schedule.anchor, s.schedule.offset_days, s.schedule.local_time)
                for s in self.steps]
        if len(set(keys)) != len(keys):
            raise ValueError("Two steps cannot share the same schedule")
        checkpoints = [s.profile_checkpoint for s in self.steps if s.profile_checkpoint is not None]
        if len(set(checkpoints)) != len(checkpoints):
            raise ValueError("Two steps cannot record the same profile checkpoint")
        return self

    def digest(self) -> str:
        canonical = json.dumps(self.model_dump(mode="json", by_alias=True), sort_keys=True,
                               separators=(",", ":"))
        return hashlib.sha256(canonical.encode()).hexdigest()


_ZONES = frozenset(available_timezones())


def choose(step: Step, facts: Facts) -> tuple[Action, str]:
    """IF / ELSE IF / ELSE: first matching clause wins; returns action and branch label."""
    for i, clause in enumerate(step.clauses):
        if evaluate(clause.when, facts):
            return clause.then, "if" if i == 0 else f"else-if-{i}"
    return step.otherwise, "else"


# ---- Scheduling -------------------------------------------------------------------------------

def resolve_local(day: date, wall: str, zone: ZoneInfo) -> tuple[datetime, str]:
    """Local wall time -> aware instant. DST gap: move forward to the first valid minute.
    DST fold (repeated hour): use the first occurrence (fold=0). Returns note for preview."""
    hh, mm = map(int, wall.split(":"))
    naive = datetime.combine(day, time(hh, mm))
    first = naive.replace(tzinfo=zone, fold=0)
    second = naive.replace(tzinfo=zone, fold=1)
    roundtrip = first.astimezone(UTC).astimezone(zone).replace(tzinfo=None)
    if roundtrip != naive:  # nonexistent local time (spring-forward gap)
        probe = naive
        for _ in range(180):
            probe += timedelta(minutes=1)
            candidate = probe.replace(tzinfo=zone)
            if candidate.astimezone(UTC).astimezone(zone).replace(tzinfo=None) == probe:
                return candidate, "shifted past DST gap"
        raise ValueError("Unresolvable local time")
    if first.utcoffset() != second.utcoffset():
        return first, "ambiguous DST hour; first occurrence used"
    return first, ""


def _quiet(local: datetime, window: QuietHours) -> bool:
    hm = local.strftime("%H:%M")
    if window.start < window.end:
        return window.start <= hm < window.end
    return hm >= window.start or hm < window.end


def delivery_block(at: datetime, rule: RuleDefinition) -> str | None:
    """Apply the approved local clock even to a late claim, acknowledgment or retry."""
    local = at.astimezone(ZoneInfo(rule.timezone))
    if rule.policy.business_days_only and local.weekday() >= 5:
        return "outside business days"
    if rule.policy.quiet_hours and _quiet(local, rule.policy.quiet_hours):
        return "quiet hours"
    return None


def _apply_policy(at: datetime, policy: Policy, zone: ZoneInfo) -> tuple[datetime, str]:
    notes: list[str] = []
    local = at.astimezone(zone)
    for _ in range(14):
        moved = False
        if policy.business_days_only and local.weekday() >= 5:
            monday = local.date() + timedelta(days=7 - local.weekday())
            local, note = resolve_local(monday, local.strftime("%H:%M"), zone)
            notes.append("moved to next business day")
            if note:
                notes.append(note)
            moved = True
        if policy.quiet_hours:
            qs, qe = policy.quiet_hours.start, policy.quiet_hours.end
            hm = local.strftime("%H:%M")
            if _quiet(local, policy.quiet_hours):
                day = local.date() if (qs < qe or hm < qe) else local.date() + timedelta(days=1)
                local, note = resolve_local(day, qe, zone)
                notes.append("moved after quiet hours")
                if note:
                    notes.append(note)
                moved = True
        if not moved:
            return local, "; ".join(notes)
    raise ValueError("No available time within the schedule policy")


def missed_run(scheduled: datetime, now: datetime, policy: Policy) -> bool:
    """Compare absolute instants at the same minute precision as the approved rule."""
    minute = now.astimezone(UTC).replace(second=0, microsecond=0)
    return minute - scheduled.astimezone(UTC) > timedelta(hours=policy.missed_run_grace_hours)


class Occurrence(StrictModel):
    step_index: int
    step_name: str
    local: str
    utc: str
    note: str


def schedule(rule: RuleDefinition, *, issue_date: date, due_date: date,
             approved_at: datetime) -> list[Occurrence]:
    if approved_at.utcoffset() is None or due_date < issue_date:
        raise ValueError("Invalid schedule dates")
    try:
        return _occurrences(rule, issue_date, due_date, approved_at)
    except OverflowError as exc:
        raise ValueError("Choose dates within the supported calendar range.") from exc


def _occurrences(rule: RuleDefinition, issue_date: date, due_date: date,
                 approved_at: datetime) -> list[Occurrence]:
    zone = ZoneInfo(rule.timezone)
    out: list[Occurrence] = []
    for i, step in enumerate(rule.steps):
        sch = step.schedule
        base = {"due_date": due_date, "issue_date": issue_date,
                "approval": approved_at.astimezone(zone).date()}[sch.anchor]
        at, note = resolve_local(base + timedelta(days=sch.offset_days), sch.local_time, zone)
        at, policy_note = _apply_policy(at, rule.policy, zone)
        out.append(Occurrence(step_index=i, step_name=step.name, local=at.isoformat(),
                              utc=at.astimezone(UTC).isoformat(),
                              note="; ".join(x for x in (note, policy_note) if x)))
    ordered = sorted(out, key=lambda o: o.utc)
    for a, b in pairwise(ordered):
        gap = datetime.fromisoformat(b.utc) - datetime.fromisoformat(a.utc)
        if gap < timedelta(hours=rule.policy.min_spacing_hours):
            # The builder reads the number to show this on the step itself.
            raise ValueError(f"Step {b.step_index + 1} '{b.step_name}' is too close to step "
                             f"{a.step_index + 1} '{a.step_name}'. The minimum spacing is "
                             f"{rule.policy.min_spacing_hours} hours.")
    return ordered


# ---- Default template (owner edits before approval; nothing is preapproved) -----------------

def unpaid() -> StatusIs:
    return StatusIs(fact="payment_status", any_of=["unpaid", "partially_paid"])


def validate_group_schedule(rule: RuleDefinition) -> None:
    """What the queue, the client profile and the history rely on in every Group Collection.

    Reads use this too, so it accepts every plan that could ever be approved. The limits that
    protect clients apply to new drafts only, see collection_plan.plan_problems.
    """
    when = [(s.schedule.offset_days, s.schedule.local_time) for s in rule.steps]
    if any(s.schedule.anchor != "due_date" for s in rule.steps):
        raise ValueError("Group Collection counts every step from the due date")
    if when != sorted(when):
        raise ValueError("Group Collection steps must follow their dates")
    if {s.profile_checkpoint for s in rule.steps} - {None} != {7, 30}:
        raise ValueError("Group Collection needs its day 7 and day 30 checks")


def lead_days(rule: RuleDefinition) -> int:
    """How long before the due date an invoice joins a Group Collection.

    Three days as before, or earlier when the first step runs earlier. The database works out the
    same number in vayad_private.collection_lead_days.
    """
    return max(3, -min(s.schedule.offset_days for s in rule.steps))


def group_collection_rule(timezone: str = "Asia/Manila") -> RuleDefinition:
    """Built-in draft policy. The courtesy reminder precedes three collection attempts."""
    def step(name: str, offset: int, action: Action,
             checkpoint: Literal[7, 30] | None = None) -> Step:
        return Step(
            name=name, schedule=Schedule(anchor="due_date", offset_days=offset, local_time="09:00"),
            profile_checkpoint=checkpoint,
            clauses=[Clause(when=All(all=[
                unpaid(), IsTrue(fact="reply_observed", equals=False),
                IsTrue(fact="disputed", equals=False),
                IsTrue(fact="payment_pending", equals=False),
                IsTrue(fact="proof_pending", equals=False),
            ]), then=action)], otherwise="record_activity",
        )

    return RuleDefinition(name="Group Invoice Collection", timezone=timezone,
                          policy=Policy(max_sends=4), steps=[
        step("Courtesy reminder", -3, "send_invoice"),
        step("Collection attempt 1", 0, "send_due_notice"),
        step("Collection attempt 2", 7, "send_reminder", 7),
        step("Collection attempt 3", 30, "send_final_notice", 30),
    ])


def example_rule(timezone: str = "Asia/Manila") -> RuleDefinition:
    """Example from the brief: due 2027-01-20 -> sends on 17, 19, 20, 23, 27 Jan at 09:00."""
    def step(name: str, offset: int, action: Action, *, final: bool = False) -> Step:
        clauses = [Clause(when=IsTrue(fact="disputed"), then="request_review"),
                   Clause(when=All(all=[unpaid(), IsTrue(fact="recipient_valid")]), then=action)]
        return Step(name=name, schedule=Schedule(anchor="due_date", offset_days=offset,
                                                 local_time="09:00"),
                    clauses=clauses, otherwise="request_review" if final else "record_activity")
    return RuleDefinition(name="Reminder before due date", timezone=timezone, steps=[
        step("Send invoice", -3, "send_invoice"),
        step("Friendly reminder", -1, "send_reminder"),
        step("Due-date notice", 0, "send_due_notice"),
        step("Overdue follow-up", 3, "send_reminder"),
        step("Final scheduled reminder", 7, "send_final_notice", final=True),
    ])
