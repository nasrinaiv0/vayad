"""Acceptance matrix for scheduled collection (fake clock, fake providers, fictional data)."""
from __future__ import annotations

import threading
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import replace
from datetime import date, datetime, timedelta

import pytest
from pydantic import ValidationError

from services.api.automation import (
    Clause,
    IsTrue,
    RuleDefinition,
    Schedule,
    Step,
    example_rule,
    schedule,
)
from services.api.mail import Ambiguous, Permanent, Transient
from services.api.payments import SignatureError, reconcile, resolve_portal, submit_proof
from services.api.store import State

from .fixtures import MERCHANTS, OWNER, World, build, event_body, manila


def sent_actions(w: World) -> list[str]:
    return [j.action for j in sorted(w.store.state.jobs.values(), key=lambda j: j.run_at)
            if j.state == "provider_accepted"]


def pay(w: World, event_id: str, amount: int, at: datetime, kind: str = "payment.paid",
        **kw: str) -> str:
    body = event_body(w, event_id, kind, amount, at=at, **kw)
    event = w.payments.verify({"Vayad-Signature": w.payments.sign(body, at)}, body, at)
    return reconcile(w.store, event, merchants=MERCHANTS, now=at)


def test_example_schedule_three_days_before_due_at_local_nine() -> None:
    occ = schedule(example_rule(), issue_date=date(2027, 1, 6), due_date=date(2027, 1, 20),
                   approved_at=manila(2027, 1, 10))
    assert [o.local for o in occ] == [
        "2027-01-17T09:00:00+08:00", "2027-01-19T09:00:00+08:00", "2027-01-20T09:00:00+08:00",
        "2027-01-23T09:00:00+08:00", "2027-01-27T09:00:00+08:00"]
    assert occ[0].utc == "2027-01-17T01:00:00+00:00"


def test_dst_gap_and_fold_are_deterministic() -> None:
    def rule(tz: str, time: str) -> RuleDefinition:
        return RuleDefinition(name="DST", timezone=tz, steps=[Step(
            name="s", schedule=Schedule(anchor="due_date", offset_days=0, local_time=time))])
    gap = schedule(rule("America/New_York", "02:30"), issue_date=date(2027, 3, 1),
                   due_date=date(2027, 3, 14), approved_at=manila(2027, 3, 1))[0]
    assert gap.local == "2027-03-14T03:00:00-04:00" and "gap" in gap.note
    fold = schedule(rule("America/New_York", "01:30"), issue_date=date(2027, 11, 1),
                    due_date=date(2027, 11, 7), approved_at=manila(2027, 11, 1))[0]
    assert fold.local == "2027-11-07T01:30:00-04:00" and "first occurrence" in fold.note


def test_invalid_rules_rejected() -> None:
    base = example_rule().model_dump(mode="json", by_alias=True)
    for bad in ({**base, "timezone": "Mars/Base"},
                {**base, "steps": base["steps"] * 3},
                {**base, "policy": {**base["policy"], "max_sends": 50}},
                {**base, "steps": [{**base["steps"][0], "otherwise": "wire_money"}]},
                {**base, "steps": [base["steps"][0], base["steps"][0]]}):
        with pytest.raises(ValidationError):
            RuleDefinition.model_validate(bad)
    with pytest.raises(ValueError, match="minimum spacing"):
        tight = RuleDefinition(name="tight", timezone="UTC", steps=[
            Step(name="a", schedule=Schedule(anchor="due_date", offset_days=0, local_time="09:00")),
            Step(name="b", schedule=Schedule(anchor="due_date", offset_days=0, local_time="10:00"))])
        schedule(tight, issue_date=date(2027, 1, 1), due_date=date(2027, 1, 5),
                 approved_at=manila(2027, 1, 1))


def test_no_payment_follows_schedule_and_stops_at_limit() -> None:
    w = build()
    for day in (17, 19, 20, 23, 27):
        w.engine.run_due("w1", manila(2027, 1, day, 9, 1))
    assert sent_actions(w) == ["send_invoice", "send_reminder", "send_due_notice",
                               "send_reminder", "send_final_notice"]
    first = w.mail.sent[next(iter(w.mail.sent))]
    assert "billing@horizon.example" in first.text and "https://pay.vayad.example/pay/" in first.text
    assert "₱25,000.00" in first.text and first.recipient == "ap@atlas.example"
    a = w.store.state.assignments[w.assignment]
    assert a.status == "stopped" and a.stop_reason == "schedule complete; unpaid"
    kinds = [e.kind for e in w.store.state.activity]
    assert kinds.count("email.accepted") == 5 and "automation.review" in kinds
    assert all("accepted by the sample email service" in entry.summary
               for entry in w.store.state.activity if entry.kind == "email.accepted")
    # Running again sends nothing more.
    w.engine.run_due("w1", manila(2027, 2, 15, 9))
    assert len(w.mail.sent) == 5


def test_payment_before_dispatch_cancels_without_send() -> None:
    w = build()
    w.engine.run_due("w1", manila(2027, 1, 17, 9, 1))
    assert pay(w, "evt_1", 2_500_000, manila(2027, 1, 18, 15)) == "applied"
    w.engine.run_due("w1", manila(2027, 1, 19, 9, 1))
    assert sent_actions(w) == ["send_invoice"]
    states = {j.state for j in w.store.state.jobs.values() if j.step_index > 0}
    assert states == {"cancelled"}
    assert w.store.state.assignments[w.assignment].status == "completed"
    assert resolve_portal(w.store, w.token, manila(2027, 1, 19)) is None  # revoked after payment


@pytest.mark.parametrize("change", ["paid", "partial", "recipient", "sender", "token", "approval"])
def test_payment_between_claim_and_dispatch_is_caught_by_fresh_guard(change: str) -> None:
    """Payment verified after the outbox intent is written but before the provider call."""
    w = build()
    now = manila(2027, 1, 17, 9, 1)
    [job_id] = w.engine.claim("w1", now)
    real = w.store.transaction
    calls = {"n": 0}

    @contextmanager
    def hooked() -> Iterator[State]:
        calls["n"] += 1
        if calls["n"] == 2:  # second transaction of run(): the pre-dispatch guard
            assert w.store.state.jobs[job_id].state == "dispatch_pending"
            if change in ("paid", "partial"):
                assert pay(w, "evt_1", 2_500_000 if change == "paid" else 1_000_000, now) == "applied"
            else:
                with real() as current:
                    connection = current.connections[current.assignments[w.assignment].connection_id]
                    if change == "recipient":
                        current.clients["cl_atlas"].email = "new@example.org"
                    elif change == "sender":
                        connection.sender = "new@example.org"
                    elif change == "token":
                        connection.token_ref = "new-mailbox-reference"
                    elif change == "approval":
                        current.memberships[:] = [m for m in current.memberships if m.user_id != OWNER]
        with real() as s:
            yield s
    w.store.transaction = hooked  # type: ignore[method-assign]
    assert w.engine.run(job_id, "w1", now) == "cancelled"
    w.store.transaction = real  # type: ignore[method-assign]
    assert w.mail.calls == 0
    assert w.store.state.outbox[w.store.state.jobs[job_id].idempotency_key]["state"] == "cancelled"


def test_partial_payment_updates_balance_and_reminder_amount() -> None:
    w = build()
    w.engine.run_due("w1", manila(2027, 1, 17, 9, 1))
    assert pay(w, "evt_1", 1_000_000, manila(2027, 1, 18)) == "applied"
    w.engine.run_due("w1", manila(2027, 1, 19, 9, 1))
    reminder = list(w.mail.sent.values())[-1]
    assert "₱15,000.00 remains outstanding" in reminder.text
    view = resolve_portal(w.store, w.token, manila(2027, 1, 19))
    assert view and view.outstanding_minor == 1_500_000 and view.status == "partially_paid"


def test_duplicate_replayed_forged_and_stale_events() -> None:
    w = build()
    at = manila(2027, 1, 18)
    assert pay(w, "evt_1", 500_000, at) == "applied"
    assert pay(w, "evt_1", 500_000, at) == "duplicate"
    assert pay(w, "evt_2", 500_000, at) == "duplicate"  # same payment id, new event id
    body = event_body(w, "evt_3", "payment.paid", 2_000_000, payment_id="pay_x", at=at)
    with pytest.raises(SignatureError):
        w.payments.verify({"Vayad-Signature": w.payments.sign(body, at, b"x" * 32)}, body, at)
    with pytest.raises(SignatureError):
        w.payments.verify({"Vayad-Signature": w.payments.sign(body, at - timedelta(hours=1))},
                          body, at)
    with pytest.raises(SignatureError):
        w.payments.verify({}, body, at)
    assert pay(w, "evt_4", 2_000_000, at, payment_id="pay_y", merchant="merchant_evil") == "rejected"
    assert pay(w, "evt_5", 100, at, payment_id="pay_z", currency="USD") == "review"
    paid = sum(a["amount_minor"] for a in w.store.state.allocations)
    assert paid == 500_000


def test_overpayment_refund_and_dispute_route_to_review() -> None:
    w = build()
    at = manila(2027, 1, 18)
    assert pay(w, "evt_1", 3_000_000, at) == "review"
    allocs = w.store.state.allocations
    assert sum(a["amount_minor"] for a in allocs) == 2_500_000
    assert any(a["kind"] == "credit" and a["excess_minor"] == 500_000 for a in allocs)
    assert pay(w, "evt_2", 3_000_000, at, kind="payment.refunded") == "review"
    assert sum(a["amount_minor"] for a in w.store.state.allocations) == 0
    # Reversal never restarts dunning automatically.
    assert w.store.state.assignments[w.assignment].status == "completed"

    w2 = build()
    assert pay(w2, "evt_d", 0, at, kind="payment.disputed") == "review"
    w2.engine.run_due("w1", manila(2027, 1, 17, 9, 1))
    assert w2.mail.calls == 0
    assert w2.store.state.assignments[w2.assignment].stop_reason == "dispute"


def test_proof_submission_is_unverified_and_pauses() -> None:
    w = build()
    submit_proof(w.store, w.token, note_text="Bank transfer ref 123 (fictional)",
                 now=manila(2027, 1, 16))
    w.engine.run_due("w1", manila(2027, 1, 17, 9, 1))
    assert w.mail.calls == 0
    assert sum(a["amount_minor"] for a in w.store.state.allocations) == 0
    proof_events = [e for e in w.store.state.activity if e.kind == "payment.proof_submitted"]
    assert proof_events[0].certainty == "unverified"


def test_concurrent_workers_never_double_send() -> None:
    w = build()
    now = manila(2027, 1, 17, 9, 1)
    results: list[list[str]] = []

    def work(name: str) -> None:
        results.append(w.engine.run_due(name, now))
    threads = [threading.Thread(target=work, args=(f"w{i}",)) for i in range(4)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert w.mail.calls == 1 and len(w.mail.sent) == 1


def test_lease_expiry_after_ambiguous_send_reconciles_instead_of_resending() -> None:
    w = build()
    w.mail.script = ["accept_then_timeout"]
    now = manila(2027, 1, 17, 9, 1)
    w.engine.run_due("w1", now)
    assert sent_actions(w) == ["send_invoice"] and w.mail.calls == 1

    # Worker crash while dispatch_pending: lease expires, another worker recovers by lookup.
    w2 = build()
    now = manila(2027, 1, 17, 9, 1)
    [job_id] = w2.engine.claim("crashed", now)
    with w2.store.transaction() as s:
        s.jobs[job_id].state = "dispatch_pending"
        s.outbox[s.jobs[job_id].idempotency_key] = {"state": "dispatch_pending"}
    later = now + timedelta(minutes=10)
    w2.engine.run_due("w2", later)
    job = w2.store.state.jobs[job_id]
    assert job.state == "retry_scheduled" and w2.mail.calls == 0  # provider never saw it
    w2.engine.run_due("w2", later + timedelta(minutes=5))
    assert w2.store.state.jobs[job_id].state == "provider_accepted" and w2.mail.calls == 1


def test_unknown_outcome_without_provider_lookup_is_held() -> None:
    w = build()
    w.mail.script = [Ambiguous("socket reset")]
    w.mail.lookup = lambda key, ref: ("unsupported", None)  # type: ignore[method-assign,assignment]
    w.engine.run_due("w1", manila(2027, 1, 17, 9, 1))
    job = next(j for j in w.store.state.jobs.values() if j.step_index == 0)
    assert job.state == "unknown"
    w.engine.run_due("w1", manila(2027, 1, 17, 12))
    assert w.mail.calls == 1


def test_transient_retry_is_bounded_and_separate_from_business_schedule() -> None:
    w = build()
    w.mail.script = [Transient("429", 120)] * 5
    t = manila(2027, 1, 17, 9, 1)
    for _ in range(8):
        w.engine.run_due("w1", t)
        t += timedelta(hours=3)
    job = next(j for j in w.store.state.jobs.values() if j.step_index == 0)
    assert job.state == "dead_letter" and job.transport_attempts == 5
    assert w.store.state.assignments[w.assignment].sends == 0


def test_bounce_suppresses_recipient_and_revoked_connection_pauses() -> None:
    w = build()
    w.mail.script = [Permanent("mailbox does not exist", bounce=True)]
    w.engine.run_due("w1", manila(2027, 1, 17, 9, 1))
    w.engine.run_due("w1", manila(2027, 1, 19, 9, 1))
    assert w.mail.calls == 1
    assert any(e.kind == "email.bounced" for e in w.store.state.activity)

    w2 = build()
    w2.engine.revoke_connection("conn_1", actor=OWNER, now=manila(2027, 1, 16))
    w2.engine.run_due("w1", manila(2027, 1, 17, 9, 1))
    assert w2.mail.calls == 0
    assert w2.store.state.assignments[w2.assignment].stop_reason == "connection revoked"


def test_due_date_extension_moves_pending_steps_only() -> None:
    w = build()
    w.engine.run_due("w1", manila(2027, 1, 17, 9, 1))
    w.engine.change_due_date("inv_48", date(2027, 1, 30), actor=OWNER, now=manila(2027, 1, 18))
    w.engine.run_due("w1", manila(2027, 1, 19, 9, 1))  # old reminder date: nothing
    assert w.mail.calls == 1
    pending = sorted(j.local_intent for j in w.store.state.jobs.values() if j.state == "scheduled")
    assert pending[0] == "2027-01-29T09:00:00+08:00"
    assert not any(j.step_index == 0 and j.occurrence == 1 for j in w.store.state.jobs.values())


def test_pause_resume_and_missed_run_policy() -> None:
    w = build()
    w.engine.set_paused(w.assignment, True, actor=OWNER, now=manila(2027, 1, 16))
    w.engine.run_due("w1", manila(2027, 1, 17, 9, 1))
    assert w.mail.calls == 0
    w.engine.set_paused(w.assignment, False, actor=OWNER, now=manila(2027, 1, 18, 9))
    w.engine.run_due("w1", manila(2027, 1, 18, 9, 1))
    first = next(j for j in w.store.state.jobs.values() if j.step_index == 0)
    assert first.reason in ("missed while paused", "workflow paused (owner)")
    assert w.mail.calls == 0


def test_cross_workspace_and_unauthorized_actions_denied() -> None:
    w = build()
    with pytest.raises(PermissionError):
        w.engine.approve("ws_horizon", example_rule(), actor="user_other", now=manila(2027, 1, 1))
    with pytest.raises(PermissionError):
        w.engine.set_paused(w.assignment, True, actor="user_other", now=manila(2027, 1, 1))
    with w.store.transaction() as s:
        s.connections["conn_other"] = type(s.connections["conn_1"])(
            "conn_other", "ws_other", "fake", "x@other.example")
    with pytest.raises((PermissionError, ValueError)):
        w.engine.assign("ws_horizon", "inv_48", w.version, "conn_other", actor=OWNER,
                        now=manila(2027, 1, 1))


def test_same_rule_is_approved_independently_in_each_workspace() -> None:
    rule = example_rule()
    w = build(rule)
    other = "user_other"
    with w.store.transaction() as state:
        state.clients["cl_other"] = replace(
            state.clients["cl_atlas"], id="cl_other", workspace_id="ws_other")
        state.invoices["inv_other"] = replace(
            state.invoices["inv_48"], id="inv_other", workspace_id="ws_other", client_id="cl_other")
        state.connections["conn_other"] = replace(
            state.connections["conn_1"], id="conn_other", workspace_id="ws_other")
    approved_at = manila(2027, 1, 11)
    version = w.engine.approve("ws_other", rule, actor=other, now=approved_at)
    assert version != w.version
    assert w.engine.approve("ws_other", rule, actor=other, now=manila(2027, 1, 12)) == version
    with pytest.raises(PermissionError):
        w.engine.assign("ws_other", "inv_other", w.version, "conn_other", actor=other,
                        now=approved_at)
    assignment = w.engine.assign("ws_other", "inv_other", version, "conn_other", actor=other,
                                 now=approved_at)
    assert w.store.state.assignments[assignment].rule_version_id == version
    rule.steps[0] = rule.steps[0].model_copy(update={"name": "Unsaved change"})
    saved = w.store.state.rule_versions
    assert saved[version]["workspace_id"] == "ws_other"
    assert saved[version]["approved_by"] == other
    assert saved[version]["approved_at"] == approved_at
    assert saved[version]["rule"].steps[0].name != rule.steps[0].name
    assert saved[w.version]["rule"].steps[0].name != rule.steps[0].name


def test_if_else_branch_and_acknowledgment() -> None:
    rule = example_rule()
    steps = list(rule.steps)
    steps[1] = Step(name="Partial check", schedule=steps[1].schedule, clauses=[
        Clause(when=IsTrue(fact="reply_observed"), then="notify_owner")],
        otherwise="send_reminder")
    rule = RuleDefinition(name=rule.name, timezone=rule.timezone, steps=steps,
                          policy=rule.policy.model_copy(update={"acknowledge_payment": True}))
    w = build(rule)
    w.engine.run_due("w1", manila(2027, 1, 17, 9, 1))
    w.engine.run_due("w1", manila(2027, 1, 19, 9, 1))
    assert sent_actions(w) == ["send_invoice", "send_reminder"]
    pay(w, "evt_1", 2_500_000, manila(2027, 1, 19, 12))
    w.engine.run_due("w1", manila(2027, 1, 19, 12, 1))
    ack = list(w.mail.sent.values())[-1]
    assert "not an official receipt" in ack.text and "/pay/" not in ack.text
    assert w.mail.calls == 3


def test_quiet_hours_and_business_days() -> None:
    rule = example_rule().model_copy(update={"policy": example_rule().policy.model_copy(update={
        "business_days_only": True})})
    occ = schedule(rule, issue_date=date(2027, 1, 6), due_date=date(2027, 1, 20),
                   approved_at=manila(2027, 1, 10))
    # 23 Jan 2027 is a Saturday -> Monday 25 Jan.
    assert occ[3].local.startswith("2027-01-25T09:00") and "business day" in occ[3].note


def test_send_guard_blocks_paid_invoice_even_if_workflow_still_active() -> None:
    """Defense in depth: a ledger allocation alone must block sending."""
    w = build()
    with w.store.transaction() as s:
        s.allocations.append({"invoice_id": "inv_48", "payment_id": "p", "amount_minor": 2_500_000,
                              "kind": "payment", "at": manila(2027, 1, 16)})
        job = next(j for j in s.jobs.values() if j.step_index == 0)
        assert s.assignments[w.assignment].status == "active"
        assert w.engine._hard_block(s, job, manila(2027, 1, 17, 9), send=True) == "invoice paid"


@pytest.mark.parametrize("retry", [False, True])
def test_dispatch_rechecks_local_quiet_time_on_every_attempt(retry: bool) -> None:
    from services.api.automation import QuietHours

    rule = example_rule()
    policy = rule.policy.model_copy(update={"quiet_hours": QuietHours(start="10:00", end="08:00")})
    w = build(rule.model_copy(update={"policy": policy}))
    if retry:
        w.mail.script = [Transient("429", 120)]
        assert w.engine.run_due("w1", manila(2027, 1, 17, 9, 59)) == ["retry_scheduled"]
    assert w.engine.run_due("w1", manila(2027, 1, 17, 11)) == ["skipped"]
    assert not sent_actions(w)
    assert "quiet hours" in next(j.reason for j in w.store.state.jobs.values() if j.step_index == 0)


@pytest.mark.parametrize("event", ["payment.refunded", "payment.disputed"])
@pytest.mark.parametrize("when", ["before_sweep", "after_sweep", "pending_delivery"])
def test_reversal_prevents_a_misleading_payment_acknowledgment(event: str, when: str) -> None:
    rule = example_rule()
    w = build(rule.model_copy(update={"policy": rule.policy.model_copy(update={"acknowledge_payment": True})}))
    now = manila(2027, 1, 18, 12)
    assert pay(w, "evt_1", 2_500_000, now) == "applied"

    def reverse() -> None:
        assert pay(w, "evt_2", 2_500_000, now, kind=event) == "review"

    if when == "before_sweep":
        reverse()
    w.engine.sweep_acknowledgments(now)
    if when == "after_sweep":
        reverse()
    if when == "pending_delivery":
        real = w.store.transaction

        @contextmanager
        def hooked() -> Iterator[State]:
            if any(j.state == "dispatch_pending" for j in w.store.state.jobs.values()):
                w.store.transaction = real  # type: ignore[method-assign]
                reverse()
            with real() as state:
                yield state
        w.store.transaction = hooked  # type: ignore[method-assign]
    w.engine.run_due("w1", now)
    assert w.mail.calls == 0
    assert not sent_actions(w)
