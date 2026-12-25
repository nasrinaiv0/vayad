"""Decisions shared by the collection preview, execution engine and durable worker.

The preview accepts only the fields a rule can inspect. It has no access to
recipients, delivery providers, payment events or persistent jobs.
"""
from datetime import date, datetime, timedelta
from itertools import product
from typing import Literal
from zoneinfo import ZoneInfo

from pydantic import Field, model_validator

from .automation import (
    SEND_ACTIONS,
    Action,
    Facts,
    Occurrence,
    Policy,
    RuleDefinition,
    Step,
    choose,
    delivery_block,
    missed_run,
    schedule,
)
from .channels import channel_ready
from .collection_plan import PlanCheck, check_plan
from .domain import StrictModel
from .invoicing import is_overdue

CollectionPath = Literal["paid", "review", "outstanding"]


class MissingDecisionFacts(ValueError):
    """A recipient or extension fact would change the selected branch."""


def invoice_decision(step: Step, facts: Facts, recipient_valid: bool | None) -> tuple[Action, str]:
    # Extensions have no durable evidence. An unsuppressed recipient is also
    # unknown until checked. Never present one possible branch as authoritative.
    recipients = (False, True) if recipient_valid is None else (recipient_valid,)
    branches = {
        choose(step, {**facts, "extension_requested": extension, "recipient_valid": recipient})
        for extension, recipient in product((False, True), recipients)
    }
    if len(branches) != 1:
        raise MissingDecisionFacts()
    return branches.pop()


def response_reason(facts: Facts) -> str | None:
    """A response needs attention. It is never evidence of settlement."""
    if facts["disputed"]:
        return "invoice disputed"
    if facts["payment_pending"]:
        return "payment pending"
    if facts["proof_pending"]:
        return "payment proof pending review"
    if facts["reply_observed"]:
        return "client replied"
    if facts.get("extension_requested"):
        return "extension requested"
    return None


def payment_complete(facts: Facts) -> bool:
    return facts["payment_status"] in ("paid", "overpaid") or facts["outstanding_minor"] == 0


def reminder_block(facts: Facts, policy: Policy) -> str | None:
    """An owner-selected send is still subject to the invoice and contact checks."""
    if not facts["invoice_issued"]:
        return "invoice not issued"
    if payment_complete(facts):
        return "invoice paid"
    if reason := response_reason(facts):
        return reason
    if not facts["connection_healthy"]:
        return "email connection unavailable"
    if not facts.get("recipient_valid"):
        return "recipient invalid, opted out or suppressed"
    if int(facts["sends_so_far"]) >= policy.max_sends:
        return "send limit reached"
    return None


def collection_path(facts: Facts) -> CollectionPath:
    if not facts["invoice_issued"]:
        return "review"
    if payment_complete(facts):
        return "paid"
    if response_reason(facts) or not facts["recipient_valid"] or not facts["connection_healthy"]:
        return "review"
    return "outstanding"


class ScenarioFacts(StrictModel):
    payment_status: Literal["unpaid", "partially_paid", "paid", "overpaid"]
    outstanding_minor: int = Field(ge=0, le=10**15)
    overdue: bool
    days_past_due: int = Field(ge=0, le=3652059)
    disputed: bool = False
    extension_requested: bool = False
    payment_pending: bool = False
    proof_pending: bool = False
    recipient_valid: bool = True
    connection_healthy: bool = True
    reply_observed: bool = False
    invoice_issued: bool = True
    sends_so_far: int = Field(default=0, ge=0)

    @model_validator(mode="after")
    def consistent_balance(self) -> ScenarioFacts:
        if (self.payment_status in ("paid", "overpaid")) != (self.outstanding_minor == 0):
            raise ValueError("The payment state and outstanding balance do not agree")
        return self


class SimulationRequest(StrictModel):
    rule: RuleDefinition
    facts: ScenarioFacts


class SimulatedStep(StrictModel):
    step_index: int
    step: str
    branch: str
    action: Action
    blocked_by_safety: str | None
    path: CollectionPath
    profile_checkpoint: Literal[7, 30] | None


class DatedPlan(StrictModel):
    digest: str
    occurrences: list[Occurrence]
    simulation: list[SimulatedStep] | None = Field(default=None, exclude_if=lambda value: value is None)


class SchedulePreview(DatedPlan):
    # Only with facts to test: a plain request for dates keeps its published form.
    check: PlanCheck | None = Field(default=None, exclude_if=lambda value: value is None)


def dated_plan(rule: RuleDefinition, issue: date, due: date, approved: datetime,
               facts: ScenarioFacts | None, *, invoice_backed: bool = False) -> DatedPlan:
    occurrences = schedule(rule, issue_date=issue, due_date=due, approved_at=approved)
    simulation = simulate_steps(rule, facts, occurrences=occurrences, due=due,
                                approved_at=approved, invoice_backed=invoice_backed) if facts else None
    return DatedPlan(digest=rule.digest(), occurrences=occurrences, simulation=simulation)


def forecast(rule: RuleDefinition, issue: date, due: date, approved: datetime,
             facts: ScenarioFacts | None) -> SchedulePreview:
    plan = dated_plan(rule, issue, due, approved, facts)
    return SchedulePreview(digest=plan.digest, occurrences=plan.occurrences, simulation=plan.simulation,
                           check=check_plan(rule) if facts else None)


def simulate_steps(
    rule: RuleDefinition, scenario: ScenarioFacts,
    *, occurrences: list[Occurrence] | None = None, due: date | None = None,
    approved_at: datetime | None = None, invoice_backed: bool = False,
) -> list[SimulatedStep]:
    """Walk one scenario in schedule order, carrying the send count and stop decision.

    Callers without invoice dates can still test one fixed set of facts in
    definition order. A timed preview uses each occurrence's local calendar day.
    """
    facts: Facts = scenario.model_dump()
    order = [o.step_index for o in occurrences] if occurrences is not None else list(range(len(rule.steps)))
    stopped = False
    prior_send: datetime | None = None
    rows: list[SimulatedStep] = []
    for n, index in enumerate(order):
        step = rule.steps[index]
        scheduled = datetime.fromisoformat(occurrences[n].utc) if occurrences is not None else None
        execution = max(scheduled, approved_at) if scheduled and approved_at else scheduled
        expired = scheduled is not None and execution is not None and missed_run(scheduled, execution, rule.policy)
        if execution is not None and due is not None:
            day = execution.astimezone(ZoneInfo(rule.timezone)).date()
            facts["days_past_due"] = max(0, (day - due).days)
            facts["overdue"] = is_overdue(lifecycle="issued" if scenario.invoice_issued else "draft",
                                          due_date=due, outstanding_minor=scenario.outstanding_minor, today=day)
        path = collection_path(facts)
        checkpoint = None
        if stopped:
            action: Action = "stop"
            branch = "stopped"
            block: str | None = "workflow stopped earlier"
        else:
            if invoice_backed and not expired:
                action, branch = invoice_decision(step, facts, recipient_valid=None)
            else:
                action, branch = choose(step, facts)
            block = "missed run" if expired else None
            if action in SEND_ACTIONS and not expired:
                block = reminder_block(facts, rule.policy)
                if block is None and not channel_ready(step.channel):
                    block = "channel not available yet"
                if execution is not None and block is None:
                    block = delivery_block(execution, rule)
                    if not block and prior_send and execution - prior_send < timedelta(hours=rule.policy.min_spacing_hours):
                        block = "minimum spacing not reached"
                if block is None:
                    prior_send = execution
                    facts["sends_so_far"] = int(facts["sends_so_far"]) + 1
            if step.profile_checkpoint is not None and path == "outstanding":
                checkpoint = step.profile_checkpoint
            stopped = action == "stop" and not expired
        rows.append(SimulatedStep(step_index=index, step=step.name, branch=branch, action=action,
                                  blocked_by_safety=block, path=path, profile_checkpoint=checkpoint))
    return rows
