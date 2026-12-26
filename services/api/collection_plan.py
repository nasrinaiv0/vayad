"""What a new Group Collection plan must respect, and what its owner sees while building it.

A plan can have extra steps, other times and other channels. These limits protect the clients who
receive it. They apply to new drafts only: a plan approved before a limit existed still loads and
still runs as it was approved.
"""
from __future__ import annotations

from datetime import datetime, time, timedelta
from typing import get_args

from .automation import (
    SEND_ACTIONS,
    Action,
    Policy,
    RuleDefinition,
    Step,
)
from .channels import Channel, channel_ready
from .domain import StrictModel
from .mail import DEFAULT_TEMPLATES

SAFE_HOURS = ("09:00", "20:00")
MIN_SPACING = timedelta(hours=20)
WEEKLY_MESSAGES = 3
WEEK = timedelta(days=7)
CHECKPOINTS = (7, 30)


class PlanProblem(StrictModel):
    """Something to change before the plan can be saved. Without an index it concerns the whole plan."""

    step_index: int | None
    message: str


class MessageText(StrictModel):
    """The words a sending action uses, with its placeholders such as {{client_name}}."""

    action: Action
    subject: str
    text: str


class ChannelState(StrictModel):
    channel: Channel
    ready: bool


class PlanCheck(StrictModel):
    """What the builder shows beside the dates."""

    problems: list[PlanProblem]
    messages: list[MessageText]
    channels: list[ChannelState]


def check_plan(rule: RuleDefinition) -> PlanCheck:
    return PlanCheck(problems=plan_problems(rule), messages=message_texts(rule), channels=channel_states())


def channel_states() -> list[ChannelState]:
    return [ChannelState(channel=channel, ready=channel_ready(channel)) for channel in get_args(Channel)]


def message_texts(rule: RuleDefinition) -> list[MessageText]:
    actions = {action for step in rule.steps for action in (*(c.then for c in step.clauses), step.otherwise)}
    return [MessageText(action=action, subject=DEFAULT_TEMPLATES[action][0], text=DEFAULT_TEMPLATES[action][1])
            for action in get_args(Action) if action in actions & SEND_ACTIONS]


def plan_problems(rule: RuleDefinition) -> list[PlanProblem]:
    found = [PlanProblem(step_index=index, message=message)
             for index, step in enumerate(rule.steps)
             if (message := _step_problem(step, rule.policy, last=index == len(rule.steps) - 1))]
    found += _timing_problems(rule)
    kept = {step.profile_checkpoint for step in rule.steps}
    found += [PlanProblem(step_index=None, message=(
        f"Keep a check {day} days after the due date. The client's page relies on it."))
        for day in CHECKPOINTS if day not in kept]
    if timedelta(hours=rule.policy.min_spacing_hours) < MIN_SPACING:
        found.append(PlanProblem(step_index=None, message="Leave at least 20 hours between two steps."))
    return found


def _step_problem(step: Step, policy: Policy, *, last: bool) -> str | None:
    if not step.name.strip():
        return "Give this step a name."
    if step.schedule.anchor != "due_date":
        return "Count this step from the due date. A group collection has no other start."
    # A message planned inside the quiet hours goes out when they end, so that time counts too.
    if step.sends() and not SAFE_HOURS[0] <= _delivery_time(step, policy) <= SAFE_HOURS[1]:
        return "Messages go out between 09:00 and 20:00. Choose a time in between."
    if not last and {c.then for c in step.clauses} | {step.otherwise} == {"stop"}:
        return "This always stops the plan here, so the steps after it never run. Add a check or move it to the end."
    return None


def _delivery_time(step: Step, policy: Policy) -> str:
    at, quiet = step.schedule.local_time, policy.quiet_hours
    if quiet is None:
        return at
    held = quiet.start <= at < quiet.end if quiet.start < quiet.end else at >= quiet.start or at < quiet.end
    return quiet.end if held else at


def _timing_problems(rule: RuleDefinition) -> list[PlanProblem]:
    """Compare the planned times. The preview also checks real dates, after weekends and quiet hours."""
    planned = [(index, step, _planned(step)) for index, step in enumerate(rule.steps)
               if step.schedule.anchor == "due_date"]
    found: list[PlanProblem] = []
    sent: list[datetime] = []
    before: datetime | None = None
    for index, step, at in planned:
        if before is not None and at < before:
            found.append(PlanProblem(step_index=index, message="This step runs before the one above it. Put the steps in date order."))
        elif before is not None and at - before < MIN_SPACING:
            found.append(PlanProblem(step_index=index, message="This step is too close to the one before it. Leave at least 20 hours."))
        before = at
        if step.sends():
            sent = [earlier for earlier in sent if at - earlier < WEEK] + [at]
            if len(sent) > WEEKLY_MESSAGES:
                found.append(PlanProblem(step_index=index, message="A client gets at most 3 messages in 7 days. Move this one later or remove it."))
    return found


def _planned(step: Step) -> datetime:
    hour, minute = map(int, step.schedule.local_time.split(":"))
    return datetime.combine(datetime(2000, 6, 1).date(), time(hour, minute)) + timedelta(days=step.schedule.offset_days)
