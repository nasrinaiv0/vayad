"""Durable collection worker: claim/lease, guards, branch evaluation, outbox and retries.

Execution semantics (mirrored by the SQL schema):
* Jobs are created transactionally per (workspace, invoice, rule version, step, occurrence,
  action) idempotency key; re-enrolment never duplicates a job.
* Workers claim due jobs under a lease. An expired lease is reclaimable; a job that already
  reached ``dispatch_pending`` is never blindly re-sent: the provider is asked first and, if
  it cannot answer, the job is held as ``unknown`` for owner review.
* Guards run at claim time and again immediately before dispatch. A payment verified before
  the second guard prevents the send. A send already handed to the provider cannot be
  recalled; that race is recorded honestly. Exactly-once external delivery is not claimed.
* Technical transport retries (bounded, exponential backoff with jitter, Retry-After) are
  separate from the owner's business follow-up schedule.
"""
from __future__ import annotations

import hashlib
import logging
import random
import secrets
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Literal
from zoneinfo import ZoneInfo

from .automation import Action, Facts, RuleDefinition, choose, delivery_block, missed_run, schedule
from .collection_decisions import payment_complete, reminder_block, response_reason
from .invoicing import is_overdue, payment_status
from .mail import (
    Accepted,
    Ambiguous,
    EmailProvider,
    Message,
    Permanent,
    SendResult,
    Transient,
    compose,
    valid_email,
)
from .market_data import MINOR_UNITS
from .payments import can_replace_hold, paid_minor, resume_workflow, review_due
from .store import (
    LEASED_JOB_STATES,
    MAX_TRANSPORT_ATTEMPTS,
    TERMINAL_JOB_STATES,
    Assignment,
    Job,
    State,
    Store,
)

log = logging.getLogger("vayad.worker")
LEASE = timedelta(minutes=5)
BACKOFF_BASE = timedelta(seconds=30)
BACKOFF_CAP = timedelta(hours=2)


def job_key(workspace: str, invoice: str, version: str, step: int, occurrence: int,
            action: str) -> str:
    raw = "|".join((workspace, invoice, version, str(step), str(occurrence), action))
    return hashlib.sha256(raw.encode()).hexdigest()


def money_text(minor: int, currency: str) -> str:
    digits = MINOR_UNITS.get(currency, 2)
    symbol = {"PHP": "₱", "USD": "$", "EUR": "€", "JPY": "¥"}.get(currency, currency + " ")
    value = Decimal(minor).scaleb(-digits)
    return f"{symbol}{value:,.{digits}f}"


@dataclass
class Engine:
    store: Store
    providers: dict[str, EmailProvider]
    portal_base: str = "https://pay.example.invalid"
    live_providers: frozenset[str] = frozenset({"fake"})
    rng: random.Random = field(default_factory=lambda: random.Random(7))
    portal_tokens: dict[str, str] = field(default_factory=dict)  # invoice -> token (server only)

    # ---- Owner actions ----------------------------------------------------------------------

    def approve(self, workspace_id: str, rule: RuleDefinition, *, actor: str,
                now: datetime) -> str:
        with self.store.transaction() as s:
            self._require_role(s, workspace_id, actor, {"owner", "admin"})
            digest = rule.digest()
            version_id = "rv_" + hashlib.sha256(f"{workspace_id}:{digest}".encode()).hexdigest()[:24]
            if version_id not in s.rule_versions:
                s.rule_versions[version_id] = {"workspace_id": workspace_id,
                                               "rule": rule.model_copy(deep=True),
                                               "approved_by": actor, "approved_at": now,
                                               "status": "active"}
            self.store.audit(s, workspace_id=workspace_id, actor=actor, action="rule.approve",
                             at=now, detail={"version": version_id, "digest": digest})
            return version_id

    def assign(self, workspace_id: str, invoice_id: str, version_id: str, connection_id: str,
               *, actor: str, now: datetime) -> str:
        with self.store.transaction() as s:
            self._require_role(s, workspace_id, actor, {"owner", "admin"})
            inv = s.invoices[invoice_id]
            version = s.rule_versions[version_id]
            conn = s.connections[connection_id]
            if inv.workspace_id != workspace_id or version["workspace_id"] != workspace_id or \
                    conn.workspace_id != workspace_id:
                raise PermissionError("Cross-workspace reference")
            if inv.lifecycle != "issued":
                raise ValueError("Only issued invoices can be automated")
            if any(a.invoice_id == invoice_id and a.status in ("active", "paused")
                   for a in s.assignments.values()):
                raise ValueError("Invoice already has an active workflow")
            assignment = Assignment("as_" + secrets.token_hex(8), workspace_id, invoice_id,
                                    version_id, connection_id)
            s.assignments[assignment.id] = assignment
            self._enqueue_steps(s, assignment, version["rule"], now, occurrence=0,
                                only_steps=None)
            self.store.audit(s, workspace_id=workspace_id, actor=actor, action="workflow.assign",
                             at=now, detail={"invoice_id": invoice_id, "version": version_id})
            self.store.record(s, workspace_id=workspace_id, client_id=inv.client_id,
                              invoice_id=inv.id, at=now, kind="automation.enabled",
                              summary=f"Workflow '{version['rule'].name}' enabled",
                              source="owner", certainty="verified", actor=actor)
            return assignment.id

    def _enqueue_steps(self, s: State, a: Assignment, rule: RuleDefinition, now: datetime, *,
                       occurrence: int, only_steps: set[int] | None) -> None:
        inv = s.invoices[a.invoice_id]
        approved_at = s.rule_versions[a.rule_version_id]["approved_at"]
        for occ in schedule(rule, issue_date=inv.issue_date, due_date=inv.due_date,
                            approved_at=approved_at):
            if only_steps is not None and occ.step_index not in only_steps:
                continue
            run_at = datetime.fromisoformat(occ.utc)
            job = Job("job_" + secrets.token_hex(8), a.workspace_id, a.invoice_id, a.id,
                      a.rule_version_id, occ.step_index, occurrence, run_at, occ.local,
                      job_key(a.workspace_id, a.invoice_id, a.rule_version_id, occ.step_index,
                              occurrence, "step"))
            if missed_run(run_at, now, rule.policy):
                job.state, job.reason = "skipped", "missed: scheduled time already passed"
            self.store.add_job(s, job)

    def change_due_date(self, invoice_id: str, new_due: date, *, actor: str, now: datetime) -> None:
        """Owner-granted extension: pending steps move; executed steps are never re-run."""
        with self.store.transaction() as s:
            inv = s.invoices[invoice_id]
            self._require_role(s, inv.workspace_id, actor, {"owner", "admin"})
            if new_due < inv.issue_date:
                raise ValueError("Due date cannot precede the issue date")
            old = inv.due_date
            inv.due_date, inv.extension_requested = new_due, False
            for a in s.assignments.values():
                if a.invoice_id != invoice_id or a.status not in ("active", "paused"):
                    continue
                pending = [j for j in s.jobs.values() if j.assignment_id == a.id and
                           j.state in ("scheduled", "retry_scheduled", "leased")]
                steps = {j.step_index for j in pending}
                occurrence = max((j.occurrence for j in s.jobs.values()
                                  if j.assignment_id == a.id), default=0) + 1
                for j in pending:
                    j.state, j.reason = "cancelled", "due date changed"
                    j.lease_owner = j.lease_until = None
                rule = s.rule_versions[a.rule_version_id]["rule"]
                self._enqueue_steps(s, a, rule, now, occurrence=occurrence, only_steps=steps)
            self.store.audit(s, workspace_id=inv.workspace_id, actor=actor,
                             action="invoice.due_date_changed", at=now,
                             detail={"from": old.isoformat(), "to": new_due.isoformat()})
            self.store.record(s, workspace_id=inv.workspace_id, client_id=inv.client_id,
                              invoice_id=inv.id, at=now, kind="invoice.extension",
                              summary=f"Due date moved from {old} to {new_due}",
                              source="owner", certainty="owner_recorded", actor=actor)

    def set_paused(self, assignment_id: str, paused: bool, *, actor: str, now: datetime) -> None:
        with self.store.transaction() as s:
            a = s.assignments[assignment_id]
            self._require_role(s, a.workspace_id, actor, {"owner", "admin"})
            if a.status not in ("active", "paused"):
                raise ValueError("Workflow has finished")
            if paused:
                a.status, a.stop_reason = "paused", "owner"
            elif due := review_due(s, a):
                raise ValueError(f"Finish the review before resuming: {due}")
            else:
                resume_workflow(s, a, now)
            inv = s.invoices[a.invoice_id]
            self.store.record(s, workspace_id=a.workspace_id, client_id=inv.client_id,
                              invoice_id=inv.id, at=now,
                              kind="automation.paused" if paused else "automation.resumed",
                              summary="Workflow paused by owner" if paused else
                              "Workflow resumed by owner", source="owner",
                              certainty="verified", actor=actor)

    def revoke_connection(self, connection_id: str, *, actor: str, now: datetime) -> None:
        with self.store.transaction() as s:
            conn = s.connections[connection_id]
            self._require_role(s, conn.workspace_id, actor, {"owner", "admin"})
            conn.status = "revoked"
            for a in s.assignments.values():
                if a.connection_id == connection_id and can_replace_hold(a):
                    a.status, a.stop_reason = "paused", "connection revoked"
            self.store.audit(s, workspace_id=conn.workspace_id, actor=actor,
                             action="connection.revoke", at=now, detail={"id": connection_id})

    # ---- Worker -----------------------------------------------------------------------------

    def claim(self, worker: str, now: datetime, limit: int = 20) -> list[str]:
        """Equivalent of ``SELECT ... FOR UPDATE SKIP LOCKED`` then lease update."""
        with self.store.transaction() as s:
            due = sorted((j for j in s.jobs.values() if self._claimable(s, j, now)),
                         key=lambda j: (j.run_at, j.id))[:limit]
            for j in due:
                if j.state == "leased" or (j.state == "dispatch_pending"):
                    j.reason = "lease recovered"
                if j.state != "dispatch_pending":
                    j.state = "leased"
                j.lease_owner, j.lease_until = worker, now + LEASE
            return [j.id for j in due]

    @staticmethod
    def _claimable(s: State, j: Job, now: datetime) -> bool:
        if j.state in LEASED_JOB_STATES:  # crash recovery runs even while paused
            return j.lease_until is not None and j.lease_until <= now
        # A paused workflow holds its jobs; resuming applies the missed-run grace policy.
        if s.assignments[j.assignment_id].status == "paused":
            return False
        if j.state == "scheduled":
            return j.run_at <= now
        if j.state == "retry_scheduled":
            return j.next_attempt_at is not None and j.next_attempt_at <= now
        return False

    def run(self, job_id: str, worker: str, now: datetime) -> str:
        with self.store.transaction() as s:
            job = s.jobs[job_id]
            if (job.lease_owner != worker or job.state not in LEASED_JOB_STATES
                    or job.lease_until is None or job.lease_until <= now):
                return "not-owner"
            if job.state == "dispatch_pending":
                return self._recover_dispatch(s, job, now)
            decision = self._decide(s, job, now)
            if decision is None:
                _settle(job)
                return job.state
            message, provider_name, token_ref = decision
            job.state, job.message_digest = "dispatch_pending", message.digest
            s.outbox[job.idempotency_key] = {"job_id": job.id, "digest": message.digest,
                                             "state": "dispatch_pending", "at": now}
        # Fresh guard immediately before the external call.
        with self.store.transaction() as s:
            job = s.jobs[job_id]
            if (job.state != "dispatch_pending" or job.lease_owner != worker
                    or job.lease_until is None or job.lease_until <= now):
                return "not-owner"
            is_ack = job.action == "send_acknowledgment"
            block = self._hard_block(s, job, now, send=not is_ack) or \
                (self._ack_block(s, job) if is_ack else "")
            if not block:
                current_rule = s.rule_versions[job.rule_version_id]["rule"]
                current = self._message(s, job, current_rule, job.action)
                if current != (message, provider_name, token_ref) or message.digest != job.message_digest:
                    block = "delivery details changed after preparation"
                elif not is_ack and choose(current_rule.steps[job.step_index], self.facts(s, job, now))[0] != job.action:
                    block = "delivery decision changed after preparation"
            if block:
                job.state, job.reason = "cancelled", block
                s.outbox[job.idempotency_key]["state"] = "cancelled"
                _settle(job)
                self._note(s, job, now, "automation.skipped", f"Send cancelled: {job.reason}")
                return job.state
        result = self.providers[provider_name].send(message, token_ref)
        with self.store.transaction() as s:
            return self._apply_result(s, s.jobs[job_id], result, now, provider_name)

    def run_due(self, worker: str, now: datetime) -> list[str]:
        self.sweep_acknowledgments(now)
        results: list[str] = []
        for job_id in self.claim(worker, now):
            try:
                results.append(self.run(job_id, worker, now))
            except Exception as exc:  # noqa: BLE001 - one bad job must not starve the queue
                results.append(self._quarantine(job_id, worker, now, exc))
        return results

    def _quarantine(self, job_id: str, worker: str, now: datetime, exc: Exception) -> str:
        """Park a job whose processing raised, so it cannot block the jobs behind it.

        Before dispatch the job fails for owner review. If the provider may already have the
        message (``dispatch_pending``), it is held as ``unknown`` and never re-sent blindly.
        """
        kind = type(exc).__name__
        log.error("automation job failed", extra={"job_id": job_id, "error_type": kind})
        with self.store.transaction() as s:
            job = s.jobs[job_id]
            if job.lease_owner != worker or job.state in TERMINAL_JOB_STATES:
                return job.state
            if job.state == "dispatch_pending":
                job.state, job.reason = "unknown", f"worker error after dispatch ({kind})"
                s.outbox[job.idempotency_key]["state"] = "unknown"
            else:
                job.state, job.reason = "failed", f"worker error ({kind})"
            _settle(job)
            self._note(s, job, now, "automation.error",
                       "Step stopped by an internal error; owner review required")
            return job.state

    # ---- Decision -----------------------------------------------------------------------------

    def facts(self, s: State, job: Job, now: datetime) -> Facts:
        inv = s.invoices[job.invoice_id]
        a = s.assignments[job.assignment_id]
        client = s.clients[inv.client_id]
        conn = s.connections[a.connection_id]
        zone = ZoneInfo(s.rule_versions[a.rule_version_id]["rule"].timezone)
        today = now.astimezone(zone).date()
        paid = paid_minor(s, inv.id)
        outstanding = max(inv.total_minor - paid, 0)
        return {
            "payment_status": payment_status(inv.total_minor, paid),
            "outstanding_minor": outstanding,
            "overdue": is_overdue(lifecycle=inv.lifecycle, due_date=inv.due_date,
                                  outstanding_minor=outstanding, today=today),
            "days_past_due": max((today - inv.due_date).days, 0),
            "disputed": inv.disputed,
            "extension_requested": inv.extension_requested,
            "payment_pending": any(p["invoice_id"] == inv.id and p["status"] == "pending"
                                   for p in s.payments.values()),
            "proof_pending": any(p["invoice_id"] == inv.id and p["status"] == "pending_review"
                                 for p in s.proofs.values()),
            "recipient_valid": valid_email(client.email) and not client.opted_out and
            (inv.workspace_id, client.email.lower()) not in s.suppressed,
            "connection_healthy": conn.status == "connected" and conn.workspace_id == inv.workspace_id,
            "reply_observed": any(
                (e.workspace_id, e.client_id, e.invoice_id) == (inv.workspace_id, inv.client_id, inv.id)
                and e.kind == "reply.observed" and e.at <= now for e in s.activity
            ),
            "invoice_issued": inv.lifecycle == "issued",
            "sends_so_far": a.sends,
        }

    def _hard_block(self, s: State, job: Job, now: datetime, *, send: bool) -> str:
        """Non-negotiable safety checks, independent of owner branches."""
        a = s.assignments[job.assignment_id]
        inv = s.invoices[job.invoice_id]
        ws = s.workspaces[job.workspace_id]
        version = s.rule_versions.get(job.rule_version_id)
        if ws.paused:
            return "workspace automation paused"
        if job.action == "send_acknowledgment":
            if (a.status, a.stop_reason) != ("completed", "paid"):
                return "acknowledgment no longer applicable"
        elif a.status != "active" or job.rule_version_id != a.rule_version_id:
            return f"workflow {a.status}" + (f" ({a.stop_reason})" if a.stop_reason else "")
        if version is None or version["status"] != "active" or \
                version["workspace_id"] != job.workspace_id:
            return "rule version not active"
        if (inv.workspace_id != job.workspace_id or a.workspace_id != job.workspace_id or a.invoice_id != inv.id
                or s.clients[inv.client_id].workspace_id != job.workspace_id):
            return "workspace mismatch"
        if not any(member.workspace_id == job.workspace_id and member.user_id == version["approved_by"]
                   and member.role in ("owner", "admin") for member in s.memberships):
            return "approver access revoked"
        rule: RuleDefinition = version["rule"]
        if job.rule_version_id != "rv_" + hashlib.sha256(f"{job.workspace_id}:{rule.digest()}".encode()).hexdigest()[:24]:
            return "approved rule changed"
        if inv.lifecycle != "issued":
            return "invoice is " + inv.lifecycle
        if (send or job.action == "send_acknowledgment") and (window := delivery_block(now, rule)):
            return window
        if not send:
            return ""
        f = self.facts(s, job, now)
        conn = s.connections[a.connection_id]
        reason = reminder_block(f, rule.policy)
        if reason:
            return f"email connection {conn.status}" if reason == "email connection unavailable" else reason
        # Only email is written below. Another app's step waits until that app has its own sender,
        # and must never turn into an email.
        channel = rule.steps[job.step_index].channel
        if channel != "email":
            return f"{channel} sending not enabled"
        if conn.provider not in self.live_providers:
            return f"{conn.provider} sending not enabled"
        spacing = timedelta(hours=rule.policy.min_spacing_hours)
        if a.last_sent_at and now - a.last_sent_at < spacing:
            return "minimum spacing not reached"
        if any(other.last_sent_at and now - other.last_sent_at < spacing
               for other in s.assignments.values()
               if other.id != a.id and other.workspace_id == a.workspace_id
               and s.invoices[other.invoice_id].client_id == inv.client_id):
            return "another reminder went to this client recently"
        return ""

    @staticmethod
    def _settled_for_acknowledgment(s: State, invoice_id: str) -> bool:
        # Reversals deliberately leave collection stopped. That state alone is not proof of settlement.
        invoice = s.invoices[invoice_id]
        return (not invoice.disputed and invoice.lifecycle == "issued"
                and paid_minor(s, invoice_id) >= invoice.total_minor > 0)

    def _ack_block(self, s: State, job: Job) -> str:
        """Verify settlement, recipient and sender before preparing and dispatching a thank-you."""
        if not self._settled_for_acknowledgment(s, job.invoice_id):
            return "payment needs review"
        a = s.assignments[job.assignment_id]
        inv = s.invoices[job.invoice_id]
        client = s.clients[inv.client_id]
        conn = s.connections[a.connection_id]
        if conn.status != "connected" or conn.workspace_id != inv.workspace_id or \
                conn.provider not in self.live_providers:
            return "email connection unavailable for acknowledgment"
        if not valid_email(client.email) or client.opted_out or \
                (inv.workspace_id, client.email.lower()) in s.suppressed:
            return "recipient invalid, opted out or suppressed"
        return ""

    def _decide(self, s: State, job: Job, now: datetime) -> tuple[Message, str, str] | None:
        block = self._hard_block(s, job, now, send=False)
        if block and s.assignments[job.assignment_id].status == "paused" and \
                job.action != "send_acknowledgment":
            # Paused after the claim: hold the job; resuming applies the grace policy.
            job.state = "retry_scheduled" if job.next_attempt_at else "scheduled"
            job.reason = block
            return None
        if block:
            job.state, job.reason = "cancelled" if "paid" in block else "skipped", block
            self._note(s, job, now, "automation.skipped", f"Step skipped: {block}")
            return None
        a = s.assignments[job.assignment_id]
        rule: RuleDefinition = s.rule_versions[a.rule_version_id]["rule"]
        if job.action == "send_acknowledgment":
            action: Action | Literal["send_acknowledgment"] = "send_acknowledgment"
            branch = "ack"
        else:
            step = rule.steps[job.step_index]
            facts = self.facts(s, job, now)
            if step.profile_checkpoint is not None:
                self._record_profile_checkpoint(s, job, now, facts, step.profile_checkpoint)
            # Technical retries have their own bounded backoff after a timely first attempt.
            if not job.transport_attempts and missed_run(job.run_at, now, rule.policy):
                job.state, job.reason = "skipped", "missed run"
                self._note(s, job, now, "automation.skipped", "The reminder window ended")
                self._maybe_finish(s, a, now)
                return None
            action, branch = choose(step, facts)
        job.reason = f"{branch} -> {action}"
        if action == "stop":
            a.status, a.stop_reason = "stopped", "workflow stop branch"
            job.state = "completed"
            self._note(s, job, now, "automation.stopped", "Workflow stopped by its own branch")
            return None
        if action in ("record_activity", "notify_owner", "request_review"):
            job.state = "completed"
            f = self.facts(s, job, now)
            text = {"record_activity": "Balance still outstanding" if f["outstanding_minor"]
                    else "Checked: nothing to send",
                    "notify_owner": "Owner notified", "request_review":
                    "Owner review requested"}[action]
            if action == "record_activity" and not payment_complete(f):
                reason = response_reason(f)
                text += (" · " + reason) if reason else "; no client response observed (not proof the email was unread)"
            self._note(s, job, now, f"automation.{action}", text)
            self._maybe_finish(s, a, now)
            return None
        is_ack = action == "send_acknowledgment"
        block = self._ack_block(s, job) if is_ack else self._hard_block(s, job, now, send=True)
        if block:
            job.state, job.reason = "cancelled" if "paid" in block else "skipped", block
            self._note(s, job, now, "automation.skipped", f"Send skipped: {block}")
            if "connection" in block and not is_ack:
                a.status, a.stop_reason = "paused", block
            return None
        job.action = action
        return self._message(s, job, rule, action)

    def _message(self, s: State, job: Job, rule: RuleDefinition, action: str) -> tuple[Message, str, str]:
        """Build the delivery again at the dispatch boundary without mutating the outbox."""
        is_ack = action == "send_acknowledgment"
        a = s.assignments[job.assignment_id]
        inv = s.invoices[job.invoice_id]
        client = s.clients[inv.client_id]
        ws = s.workspaces[inv.workspace_id]
        conn = s.connections[a.connection_id]
        outstanding = max(inv.total_minor - paid_minor(s, inv.id), 0)
        token = self.portal_tokens.get(inv.id, "")
        values = {"client_name": client.name, "invoice_number": inv.number,
                  "amount_due": money_text(outstanding if not is_ack else inv.total_minor,
                                           inv.currency),
                  "due_date": inv.due_date.strftime("%d %B %Y"), "business_name": ws.name,
                  "business_email": ws.owner_email, "business_phone": ws.owner_phone,
                  "payment_link": f"{self.portal_base}/pay/{token}" if token and not is_ack else ""}
        message: Message = compose(action=action, sender=conn.sender, recipient=client.email,
                                   values=values,
                                   include_email=rule.policy.include_owner_email,
                                   include_phone=rule.policy.include_owner_phone,
                                   include_link=rule.policy.include_payment_link and not is_ack,
                                   idempotency_key=job.idempotency_key)
        return message, conn.provider, conn.token_ref

    def _record_profile_checkpoint(self, s: State, job: Job, now: datetime, facts: Facts,
                                   day: int) -> None:
        # A dispute, pending payment or proof under review is the client responding: never "no reply".
        if (not facts["connection_healthy"] or not facts["recipient_valid"]
                or payment_complete(facts) or response_reason(facts) or any(
            event.kind == "collection.no_response" and event.data.get("job") == job.id
            for event in s.activity
        )):
            return
        inv = s.invoices[job.invoice_id]
        delivered = any(
            prior.assignment_id == job.assignment_id and prior.run_at < job.run_at
            and prior.state == "delivered" and prior.action in {
                "send_invoice", "send_due_notice", "send_reminder", "send_final_notice",
            } for prior in s.jobs.values()
        )
        summary = f"Day {day} overdue: balance outstanding and no client reply recorded."
        if not delivered:
            summary += " No prior delivery confirmed."
        self.store.record(s, workspace_id=inv.workspace_id, client_id=inv.client_id, invoice_id=inv.id,
                          at=now, kind="collection.no_response", summary=summary,
                          source="system", certainty="observed", data={
                              "job": job.id, "assignment": job.assignment_id,
                              "days_overdue_checkpoint": day, "invoice_number": inv.number,
                              "issue_date": inv.issue_date.isoformat(), "due_date": inv.due_date.isoformat(),
                              "currency": inv.currency, "original_minor": inv.total_minor,
                              "outstanding_minor": facts["outstanding_minor"],
                              "prior_delivery_confirmed": delivered, "scheduled_local": job.local_intent,
                          })

    # ---- Outcomes ------------------------------------------------------------------------------

    def _apply_result(self, s: State, job: Job, result: SendResult, now: datetime,
                      provider: str) -> str:
        a = s.assignments[job.assignment_id]
        out = s.outbox[job.idempotency_key]
        if out["state"] == "provider_accepted":
            _settle(job)
            return job.state  # another worker already recorded acceptance
        if isinstance(result, Accepted):
            job.state, job.provider_message_id = "provider_accepted", result.provider_message_id
            out["state"] = "provider_accepted"
            if job.action != "send_acknowledgment":
                a.sends += 1
                a.last_sent_at = now
            provider_label = "the sample email service" if provider == "fake" else provider
            self._note(s, job, now, "email.accepted",
                       f"{job.action.replace('_', ' ').capitalize()} accepted by {provider_label} "
                       "(acceptance is not proof of delivery)", source="provider",
                       certainty="provider_reported")
            self._maybe_finish(s, a, now)
        elif isinstance(result, Transient):
            job.transport_attempts += 1
            if job.transport_attempts >= MAX_TRANSPORT_ATTEMPTS:
                job.state, job.reason = "dead_letter", f"transport failed: {result.reason}"
                out["state"] = "failed"
                self._note(s, job, now, "email.failed",
                           "Sending failed repeatedly; owner review required")
            else:
                delay = min(BACKOFF_BASE * (2 ** (job.transport_attempts - 1)), BACKOFF_CAP)
                delay = delay * (0.5 + self.rng.random() / 2)
                if result.retry_after_seconds:
                    delay = max(delay, timedelta(seconds=min(result.retry_after_seconds, 86400)))
                job.state, job.next_attempt_at = "retry_scheduled", now + delay
                job.reason = f"transient: {result.reason}"
                out["state"] = "retry_scheduled"
        elif isinstance(result, Permanent):
            job.state, job.reason = "bounced" if result.bounce else "failed", result.reason
            out["state"] = job.state
            inv = s.invoices[job.invoice_id]
            if result.bounce:
                s.suppressed.add((inv.workspace_id, s.clients[inv.client_id].email.lower()))
            if "authorization" in result.reason or "disabled" in result.reason:
                s.connections[a.connection_id].status = "error"
                a.status, a.stop_reason = "paused", "email connection needs attention"
            self._note(s, job, now, "email.bounced" if result.bounce else "email.failed",
                       f"Email not sent: {result.reason}", source="provider",
                       certainty="provider_reported")
        else:
            assert isinstance(result, Ambiguous)
            return self._recover_dispatch(s, job, now, reason=result.reason)
        _settle(job)
        return job.state

    def _recover_dispatch(self, s: State, job: Job, now: datetime, reason: str = "") -> str:
        a = s.assignments[job.assignment_id]
        conn = s.connections[a.connection_id]
        status, pid = self.providers[conn.provider].lookup(job.idempotency_key, conn.token_ref)
        if status == "accepted":
            return self._apply_result(s, job, Accepted(pid or "recovered"), now, conn.provider)
        if status == "not_found":
            job.transport_attempts += 1
            if job.transport_attempts >= MAX_TRANSPORT_ATTEMPTS:
                job.state, job.reason = "dead_letter", "provider never received the message"
                s.outbox[job.idempotency_key]["state"] = "failed"
                self._note(s, job, now, "email.failed",
                           "Sending failed repeatedly; owner review required")
            else:
                job.state, job.next_attempt_at = "retry_scheduled", now + BACKOFF_BASE
                s.outbox[job.idempotency_key]["state"] = "retry_scheduled"
            _settle(job)
            return job.state
        job.state, job.reason = "unknown", f"outcome unknown ({reason or 'lease expired'})"
        s.outbox[job.idempotency_key]["state"] = "unknown"
        job.lease_owner = job.lease_until = None
        self._note(s, job, now, "email.unknown",
                   "Send outcome unknown; held for owner review instead of re-sending")
        return job.state

    def _maybe_finish(self, s: State, a: Assignment, now: datetime) -> None:
        open_jobs = [j for j in s.jobs.values() if j.assignment_id == a.id and
                     j.state not in TERMINAL_JOB_STATES and j.state != "unknown"]
        if open_jobs or a.status != "active":
            return
        inv = s.invoices[a.invoice_id]
        if max(inv.total_minor - paid_minor(s, inv.id), 0) > 0:
            a.status, a.stop_reason = "stopped", "schedule complete; unpaid"
            self.store.record(s, workspace_id=a.workspace_id, client_id=inv.client_id,
                              invoice_id=inv.id, at=now, kind="automation.review",
                              summary="All scheduled steps finished while unpaid; manual review",
                              source="system", certainty="verified")
        else:
            a.status = "completed"

    def sweep_acknowledgments(self, now: datetime) -> None:
        with self.store.transaction() as s:
            for a in list(s.assignments.values()):
                rule: RuleDefinition = s.rule_versions[a.rule_version_id]["rule"]
                if (a.status, a.stop_reason) != ("completed", "paid") or \
                        not rule.policy.acknowledge_payment or not self._settled_for_acknowledgment(s, a.invoice_id):
                    continue
                job = Job("job_" + secrets.token_hex(8), a.workspace_id, a.invoice_id, a.id,
                          a.rule_version_id, -1, 0, now, now.isoformat(),
                          job_key(a.workspace_id, a.invoice_id, a.rule_version_id, -1, 0, "ack"),
                          action="send_acknowledgment")
                # The workflow stays completed; the guard admits acknowledgments of paid ones.
                self.store.add_job(s, job)

    # ---- Helpers ---------------------------------------------------------------------------------

    def _note(self, s: State, job: Job, now: datetime, kind: str, summary: str, *,
              source: Literal["system", "provider"] = "system",
              certainty: Literal["verified", "provider_reported"] = "verified") -> None:
        inv = s.invoices[job.invoice_id]
        self.store.record(s, workspace_id=inv.workspace_id, client_id=inv.client_id,
                          invoice_id=inv.id, at=now, kind=kind, summary=summary, source=source,
                          certainty=certainty, data={"job": job.id, "step": job.step_index,
                                                     "scheduled_local": job.local_intent})

    @staticmethod
    def _require_role(s: State, workspace_id: str, actor: str, roles: set[str]) -> None:
        if not any(m.workspace_id == workspace_id and m.user_id == actor and m.role in roles
                   for m in s.memberships):
            raise PermissionError("Not authorized for this workspace")


def _settle(job: Job) -> None:
    """Release the lease once a job leaves a leased state (SQL CHECK on automation_jobs)."""
    if job.state not in LEASED_JOB_STATES:
        job.lease_owner = job.lease_until = None
