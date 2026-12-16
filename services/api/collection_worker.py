"""Run a bounded batch of internal collection jobs from the PostgreSQL queue."""

import argparse
import logging
import os
from datetime import UTC, datetime, timedelta
from itertools import product
from typing import Annotated
from uuid import uuid4
from zoneinfo import ZoneInfo

import psycopg
from pydantic import AwareDatetime, Strict

from .automation import SEND_ACTIONS, Facts, RuleDefinition, choose, schedule
from .collection_decisions import payment_complete, response_reason
from .database import set_worker_role, validate_database_url, verify_worker_login
from .domain import IsoDate, StrictModel
from .group_discovery import discover_due_invoices
from .invoicing import is_overdue, payment_status

BATCH_SIZE = 20
log = logging.getLogger(__name__)
JobTime = Annotated[AwareDatetime, Strict(False)]


class DecisionInput(StrictModel):
    rule: RuleDefinition
    digest: str
    step_index: int
    run_at: JobTime
    local_intent: str
    approved_at: JobTime
    at: JobTime
    issue_date: IsoDate
    due_date: IsoDate
    total_minor: int
    paid_minor: int
    disputed: bool
    payment_pending: bool
    proof_pending: bool
    recipient_valid: bool | None
    connection_healthy: bool
    reply_observed: bool
    sends_so_far: int


def decide(job: DecisionInput) -> tuple[str, str]:
    rule = job.rule
    if rule.digest() != job.digest or not 0 <= job.step_index < len(rule.steps):
        return "invalid_approval", ""

    occurrences = schedule(rule, issue_date=job.issue_date, due_date=job.due_date,
                           approved_at=job.approved_at)
    occurrence = next(item for item in occurrences if item.step_index == job.step_index)
    scheduled = datetime.fromisoformat(occurrence.utc)
    grace = timedelta(hours=rule.policy.missed_run_grace_hours)
    if job.local_intent != occurrence.local or not scheduled <= job.run_at <= scheduled + grace:
        return "stale_schedule", ""
    # The approved schedule is expressed in minutes, including when grace is zero.
    claimed_minute = job.at.astimezone(UTC).replace(second=0, microsecond=0)
    if claimed_minute > scheduled + grace:
        return "missed_run", ""

    today = job.at.astimezone(ZoneInfo(rule.timezone)).date()
    outstanding = max(job.total_minor - job.paid_minor, 0)
    facts: Facts = {
        "payment_status": payment_status(job.total_minor, job.paid_minor),
        "outstanding_minor": outstanding,
        "overdue": is_overdue(lifecycle="issued", due_date=job.due_date,
                              outstanding_minor=outstanding, today=today),
        "days_past_due": max((today - job.due_date).days, 0),
        "disputed": job.disputed,
        "payment_pending": job.payment_pending,
        "proof_pending": job.proof_pending,
        "connection_healthy": job.connection_healthy,
        "reply_observed": job.reply_observed,
        "invoice_issued": True,
        "sends_so_far": job.sends_so_far,
    }
    # Extensions and recipient suppression have no durable state. Only act when
    # every possible value selects the same branch.
    recipient_options = (False, True) if job.recipient_valid is None else (job.recipient_valid,)
    branches = {
        choose(rule.steps[job.step_index], {
            **facts, "extension_requested": extension, "recipient_valid": recipient,
        })
        for extension, recipient in product((False, True), recipient_options)
    }
    if len(branches) != 1:
        return "missing_facts", ""
    action, branch = branches.pop()
    # The queue never dispatches external mail. Even a custom send branch must
    # respect recorded responses, the ledger and the approved limit.
    if action in SEND_ACTIONS:
        if payment_complete(facts):
            return "stop", branch
        if (response_reason(facts) or job.recipient_valid is False or not job.connection_healthy
                or job.sends_so_far >= rule.policy.max_sends):
            return "request_review", branch
    return action, branch


def open_item(job: DecisionInput) -> bool:
    """Never label a recorded response as a missed reply."""
    return job.disputed or job.payment_pending or job.proof_pending or job.reply_observed


def run_batch(db: psycopg.Connection[tuple[object, ...]]) -> dict[str, int]:
    """Use one transaction per job so a crash rolls back both the claim and effects."""
    if not db.autocommit:
        raise ValueError("The collection worker requires an autocommit connection")

    outcomes: dict[str, int] = {}
    for _ in range(BATCH_SIZE):
        worker = uuid4()
        with db.transaction():
            db.execute("set local statement_timeout = '8s'")
            db.execute("set local lock_timeout = '3s'")
            db.execute("set local idle_in_transaction_session_timeout = '10s'")
            set_worker_role(db, "vayad_collection_runner")
            claimed = db.execute(
                "select * from vayad_private.claim_collection_job(%s)", (worker,),
            ).fetchone()
            if claimed is None:
                break
            job_id, gate, details = claimed
            action, branch = gate, ""
            if gate == "ready":
                try:
                    decision = DecisionInput.model_validate(details)
                    action, branch = decide(decision)
                except (ValueError, OverflowError):
                    action = "invalid_approval"
                else:
                    if (branch or action == "missed_run") and (
                        decision.rule.steps[decision.step_index].profile_checkpoint is not None
                    ) and not open_item(decision) and decision.paid_minor < decision.total_minor:
                        db.execute(
                            "select vayad_private.record_collection_checkpoint(%s, %s)",
                            (worker, job_id),
                        )
            result = db.execute(
                "select vayad_private.settle_collection_job(%s, %s, %s, %s)",
                (worker, job_id, action, branch),
            ).fetchone()
            if result is None or not isinstance(result[0], str):
                raise psycopg.DatabaseError("Invalid collection worker result")
            state = result[0]
            if state == "lease_lost":
                raise psycopg.DatabaseError("Collection job lease expired")
        outcomes[state] = outcomes.get(state, 0) + 1
    return outcomes


def check_heartbeat() -> int:
    url = os.getenv("VAYAD_COLLECTION_MONITOR_DATABASE_URL", "")
    try:
        validate_database_url(url)
        with psycopg.connect(url, sslmode="verify-full", sslrootcert="system",
                             gssencmode="disable", connect_timeout=5, prepare_threshold=None,
                             application_name="vayad-collection-monitor") as db:
            db.execute("set local statement_timeout = '3s'")
            verify_worker_login(db, "vayad_collection_monitor")
            set_worker_role(db, "vayad_collection_monitor")
            status = db.execute("select vayad_private.collection_heartbeat_status()").fetchone()
    except (psycopg.Error, ValueError) as exc:
        log.error("Collection heartbeat check failed (%s)", type(exc).__name__)
        return 1
    if status == ("healthy",):
        return 0
    if status in (("stale",), ("missing",)):
        log.error("Collection worker heartbeat is %s", status[0])
    else:
        log.error("Collection heartbeat returned an invalid state")
    return 1


def main(*, health_check: bool = False) -> int:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    if health_check:
        return check_heartbeat()
    url = os.getenv("VAYAD_COLLECTION_DATABASE_URL", "")
    if not url.startswith(("postgresql://", "postgres://")):
        log.warning("Collection worker database is unavailable")
        return 1
    try:
        validate_database_url(url)
        with psycopg.connect(url, autocommit=True, sslmode="verify-full", sslrootcert="system",
                             gssencmode="disable", connect_timeout=5, prepare_threshold=None,
                             application_name="vayad-collection-worker") as db:
            with db.transaction():
                db.execute("set local statement_timeout = '8s'")
                verify_worker_login(db, "vayad_collection_runner")
                set_worker_role(db, "vayad_collection_runner")
                available = db.execute(
                    "select has_function_privilege("
                    "to_regprocedure('vayad_private.record_collection_heartbeat(integer)'), 'EXECUTE')",
                ).fetchone()
                if available != (True,):
                    raise ValueError("Collection worker heartbeat is unavailable")
            discovery_failed = False
            if (os.getenv("VAYAD_GROUP_COLLECTION_SCAN") == "1"
                    and os.getenv("VERCEL_ENV") in ("preview", "development")):
                # Discovery is isolated: a failing candidate must not stop due reminders or the heartbeat.
                try:
                    log.info("Group discovery outcomes %s", discover_due_invoices(db))
                except (psycopg.Error, ValueError) as exc:
                    discovery_failed = True
                    log.error("Group discovery failed (%s); continuing with due jobs", type(exc).__name__)
            outcomes = run_batch(db)
            with db.transaction():
                db.execute("set local statement_timeout = '8s'")
                db.execute("set local lock_timeout = '3s'")
                set_worker_role(db, "vayad_collection_runner")
                db.execute("select vayad_private.record_collection_heartbeat(%s)",
                           (sum(outcomes.values()),))
    except (psycopg.Error, ValueError) as exc:
        log.error("Collection worker failed (%s)", type(exc).__name__)
        return 1
    log.info("Collection worker outcomes %s", outcomes)
    return 1 if discovery_failed else 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--health-check", action="store_true", help="Check the private worker heartbeat")
    raise SystemExit(main(health_check=parser.parse_args().health_check))
