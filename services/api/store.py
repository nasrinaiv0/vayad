"""Transactional in-memory store for isolated tests and the local worker emulator.

Mirrors the PostgreSQL schema in ``supabase/migrations/202612070001_automation.sql``:
unique constraints and the ``automation_jobs`` CHECK constraints are enforced here as in
SQL, so idempotency, lease and race tests exercise the same invariants. ``transaction()``
serializes writers (like row locks on the touched rows), validates the rows on commit and
rolls back every change when the block raises. Production uses the SQL schema; nothing here
is durable.
"""
from __future__ import annotations

import copy
import threading
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Any, Literal

Source = Literal["system", "provider", "owner", "client_portal"]
Certainty = Literal["verified", "provider_reported", "owner_recorded", "observed", "unverified"]
JobState = Literal["scheduled", "leased", "dispatch_pending", "retry_scheduled",
                   "provider_accepted", "delivered", "bounced", "unknown", "skipped",
                   "cancelled", "failed", "dead_letter", "completed"]
TERMINAL_JOB_STATES = frozenset({"provider_accepted", "delivered", "bounced", "skipped",
                                 "cancelled", "failed", "dead_letter", "completed"})
LEASED_JOB_STATES = frozenset({"leased", "dispatch_pending"})
MAX_TRANSPORT_ATTEMPTS = 5  # automation_jobs.transport_attempts CHECK (0..5)


class Conflict(Exception):
    """Unique-constraint or optimistic-check violation (SQLSTATE 23505 analogue)."""


@dataclass
class Workspace:
    id: str
    name: str
    timezone: str
    paused: bool = False
    owner_email: str = ""
    owner_phone: str = ""


@dataclass
class Membership:
    workspace_id: str
    user_id: str
    role: Literal["owner", "admin", "member", "viewer"]


@dataclass
class Client:
    id: str
    workspace_id: str
    name: str
    email: str
    phone: str = ""
    opted_out: bool = False


@dataclass
class Invoice:
    id: str
    workspace_id: str
    client_id: str
    number: str
    currency: str
    total_minor: int
    issue_date: date
    due_date: date
    lifecycle: Literal["draft", "issued", "void"] = "issued"
    snapshot_sha256: str = ""
    disputed: bool = False
    extension_requested: bool = False


@dataclass
class EmailConnection:
    id: str
    workspace_id: str
    provider: Literal["fake", "gmail", "outlook"]
    sender: str
    status: Literal["connected", "revoked", "expired", "error"] = "connected"
    scopes: tuple[str, ...] = ()
    token_ref: str = ""  # opaque secret-manager reference, never the token itself


@dataclass
class Job:
    id: str
    workspace_id: str
    invoice_id: str
    assignment_id: str
    rule_version_id: str
    step_index: int
    occurrence: int
    run_at: datetime
    local_intent: str
    idempotency_key: str
    state: JobState = "scheduled"
    lease_owner: str | None = None
    lease_until: datetime | None = None
    transport_attempts: int = 0
    next_attempt_at: datetime | None = None
    action: str = ""
    reason: str = ""
    provider_message_id: str | None = None
    message_digest: str | None = None


@dataclass
class Assignment:
    id: str
    workspace_id: str
    invoice_id: str
    rule_version_id: str
    connection_id: str
    status: Literal["active", "paused", "stopped", "completed"] = "active"
    sends: int = 0
    last_sent_at: datetime | None = None
    stop_reason: str = ""


@dataclass
class Activity:
    id: int
    workspace_id: str
    client_id: str
    invoice_id: str | None
    at: datetime
    kind: str
    summary: str
    source: Source
    certainty: Certainty
    actor: str = "system"
    data: dict[str, Any] = field(default_factory=dict)


@dataclass
class State:
    workspaces: dict[str, Workspace] = field(default_factory=dict)
    memberships: list[Membership] = field(default_factory=list)
    clients: dict[str, Client] = field(default_factory=dict)
    invoices: dict[str, Invoice] = field(default_factory=dict)
    connections: dict[str, EmailConnection] = field(default_factory=dict)
    rule_versions: dict[str, Any] = field(default_factory=dict)
    assignments: dict[str, Assignment] = field(default_factory=dict)
    jobs: dict[str, Job] = field(default_factory=dict)
    job_keys: set[str] = field(default_factory=set)
    outbox: dict[str, dict[str, Any]] = field(default_factory=dict)
    suppressed: set[tuple[str, str]] = field(default_factory=set)  # (workspace, email)
    # Provider event and payment IDs are unique only within one provider and merchant.
    payment_events: dict[tuple[str, str, str], dict[str, Any]] = field(default_factory=dict)
    payments: dict[str, dict[str, Any]] = field(default_factory=dict)  # by payments.payment_key
    allocations: list[dict[str, Any]] = field(default_factory=list)
    portal_links: dict[str, dict[str, Any]] = field(default_factory=dict)  # by token sha256
    proofs: dict[str, dict[str, Any]] = field(default_factory=dict)
    activity: list[Activity] = field(default_factory=list)
    audit: list[dict[str, Any]] = field(default_factory=list)
    sequences: dict[str, int] = field(default_factory=dict)


def check_constraints(s: State) -> None:
    """The CHECK constraints of ``automation_jobs``, applied on commit (SQLSTATE 23514)."""
    for job in s.jobs.values():
        leased = job.state in LEASED_JOB_STATES
        if leased != (job.lease_owner is not None and job.lease_until is not None):
            raise Conflict(f"Job {job.id} lease does not match state {job.state}")
        if (job.lease_owner is None) != (job.lease_until is None):
            raise Conflict(f"Job {job.id} lease owner and expiry must be set together")
        if not 0 <= job.transport_attempts <= MAX_TRANSPORT_ATTEMPTS:
            raise Conflict(f"Job {job.id} transport attempts out of range")
        if len(job.reason) > 200:
            raise Conflict(f"Job {job.id} reason too long")


class Store:
    def __init__(self) -> None:
        self._lock = threading.RLock()
        self.state = State()
        self._activity_seq = 0

    @contextmanager
    def transaction(self) -> Iterator[State]:
        with self._lock:
            backup = copy.deepcopy(self.state)
            seq = self._activity_seq
            try:
                yield self.state
                check_constraints(self.state)
            except BaseException:
                self.state = backup
                self._activity_seq = seq
                raise

    def read(self) -> State:
        """Snapshot for read models; callers must not mutate it."""
        with self._lock:
            return copy.deepcopy(self.state)

    # ---- helpers used inside transactions -------------------------------------------

    def add_job(self, s: State, job: Job) -> bool:
        """Insert unless the idempotency key exists (ON CONFLICT DO NOTHING)."""
        if job.idempotency_key in s.job_keys:
            return False
        s.job_keys.add(job.idempotency_key)
        s.jobs[job.id] = job
        return True

    def next_sequence(self, s: State, workspace_id: str) -> int:
        s.sequences[workspace_id] = s.sequences.get(workspace_id, 0) + 1
        return s.sequences[workspace_id]

    def record(self, s: State, *, workspace_id: str, client_id: str, invoice_id: str | None,
               at: datetime, kind: str, summary: str, source: Source,
               certainty: Certainty, actor: str = "system",
               data: dict[str, Any] | None = None) -> None:
        self._activity_seq += 1
        s.activity.append(Activity(self._activity_seq, workspace_id, client_id, invoice_id, at,
                                   kind, summary, source, certainty, actor, data or {}))

    def audit(self, s: State, *, workspace_id: str, actor: str, action: str, at: datetime,
              detail: dict[str, Any]) -> None:
        s.audit.append({"workspace_id": workspace_id, "actor": actor, "action": action,
                        "at": at.isoformat(), "detail": detail})
