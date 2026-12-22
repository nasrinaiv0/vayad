"""Regression tests for the independent review of PR #11 (findings numbered as reported)."""
from __future__ import annotations

from dataclasses import replace
from datetime import timedelta

import pytest

from services.api.automation import example_rule
from services.api.mail import Ambiguous
from services.api.payments import (
    SignatureError,
    clear_dispute,
    create_portal_link,
    paid_minor,
    payment_key,
    record_owner_payment,
    reject_proof,
    submit_proof,
)
from services.api.store import Client, Conflict, EmailConnection, Invoice, Job

from .fixtures import OWNER, World, build, event_body, manila
from .test_automation import pay, sent_actions

PAY_1 = payment_key("sandbox", "merchant_fixture_1", "pay_1")


def step0(w: World) -> Job:
    return next(j for j in w.store.state.jobs.values()
                if j.step_index == 0 and j.invoice_id == "inv_48")


# 1. One failing job must not stop the worker for every other workspace.
def test_poison_job_is_isolated_and_other_workspaces_still_send() -> None:
    w = build()
    with w.store.transaction() as s:
        # Defense in depth: SQL now rejects control characters, the worker must still cope.
        s.workspaces["ws_other"].name = "Evil\nBcc: victim@example.test"
        s.clients["cl_other"] = Client("cl_other", "ws_other", "Other client", "ap@other.example")
        s.invoices["inv_o"] = Invoice("inv_o", "ws_other", "cl_other", "INV-0001", "PHP",
                                      100_000, manila(2027, 1, 6).date(),
                                      manila(2027, 1, 20).date())
        s.connections["conn_o"] = EmailConnection("conn_o", "ws_other", "fake",
                                                  "billing@other.example", scopes=("send",))
    tokyo = example_rule().model_copy(update={"timezone": "Asia/Tokyo"})  # due an hour earlier
    version = w.engine.approve("ws_other", tokyo, actor="user_other", now=manila(2027, 1, 10, 10))
    w.engine.assign("ws_other", "inv_o", version, "conn_o", actor="user_other",
                    now=manila(2027, 1, 10, 10))
    for _ in range(3):
        w.engine.run_due("w1", manila(2027, 1, 17, 9, 1))
    poison = next(j for j in w.store.state.jobs.values()
                  if j.invoice_id == "inv_o" and j.step_index == 0)
    assert poison.state == "failed" and "ValueError" in poison.reason
    assert poison.lease_owner is None
    assert step0(w).state == "provider_accepted"
    assert w.mail.calls == 1
    assert any(e.kind == "automation.error" and e.invoice_id == "inv_o"
               for e in w.store.state.activity)


# 2. Refunding only the overpaid part must not reverse the correctly applied payment.
def test_refund_consumes_held_credit_before_reversing_applied_payment() -> None:
    w = build()
    at = manila(2027, 1, 18)
    assert pay(w, "evt_1", 3_000_000, at) == "review"
    assert pay(w, "evt_2", 500_000, at, kind="payment.refunded") == "review"
    assert paid_minor(w.store.state, "inv_48") == 2_500_000
    assert w.store.state.payments[PAY_1]["status"] == "paid"
    assert pay(w, "evt_3", 2_500_000, at, kind="payment.refunded") == "review"
    assert paid_minor(w.store.state, "inv_48") == 0
    assert w.store.state.payments[PAY_1]["status"] == "refunded"
    # A refund larger than what remains is never applied blindly.
    assert pay(w, "evt_4", 1, at, kind="payment.refunded") == "review"
    assert paid_minor(w.store.state, "inv_48") == 0


@pytest.mark.parametrize("kind", ["payment.paid", "payment.failed", "payment.refunded",
                                  "payment.disputed", "payment.dispute_closed"])
def test_verified_event_cannot_move_a_payment_to_another_invoice(kind: str) -> None:
    w = build()
    at = manila(2027, 1, 18)
    with w.store.transaction() as s:
        s.invoices["inv_49"] = replace(s.invoices["inv_48"], id="inv_49", number="INV-0049")
    other_token = create_portal_link(w.store, workspace_id="ws_horizon", invoice_id="inv_49",
                                     now=at, actor=OWNER)
    assert pay(w, "evt_original", 500_000, at) == "applied"

    other_portal = replace(w, token=other_token)
    assert pay(other_portal, "evt_unrelated", 100_000, at, kind=kind) == "rejected"
    assert pay(other_portal, "evt_unrelated", 100_000, at, kind=kind) == "duplicate"
    assert paid_minor(w.store.state, "inv_48") == 500_000
    assert paid_minor(w.store.state, "inv_49") == 0
    assert not w.store.state.invoices["inv_49"].disputed

    assert pay(w, "evt_refund", 100_000, at, kind="payment.refunded") == "review"
    assert paid_minor(w.store.state, "inv_48") == 400_000


# 3a. Jobs that fall due while a workflow is paused are held, then follow the grace policy.
def test_jobs_due_while_paused_are_held_and_sent_after_resume_within_grace() -> None:
    w = build()
    w.engine.set_paused(w.assignment, True, actor=OWNER, now=manila(2027, 1, 16))
    w.engine.run_due("w1", manila(2027, 1, 17, 9, 1))
    assert w.mail.calls == 0 and step0(w).state == "scheduled"
    w.engine.set_paused(w.assignment, False, actor=OWNER, now=manila(2027, 1, 17, 11))
    w.engine.run_due("w1", manila(2027, 1, 17, 11, 1))
    assert sent_actions(w) == ["send_invoice"]


# 3b. The owner can reject an untrusted proof or clear a dispute, then reminders continue.
def test_owner_rejects_proof_and_clears_dispute_to_resume_reminders() -> None:
    w = build()
    proof = submit_proof(w.store, w.token, note_text="Fake transfer (fictional)",
                         now=manila(2027, 1, 16))
    with pytest.raises(PermissionError):
        reject_proof(w.store, proof, actor="user_other", now=manila(2027, 1, 16, 8))
    reject_proof(w.store, proof, actor=OWNER, now=manila(2027, 1, 16, 9))
    assert w.store.state.proofs[proof]["status"] == "rejected"
    assert w.store.state.assignments[w.assignment].status == "active"
    w.engine.run_due("w1", manila(2027, 1, 17, 9, 1))
    assert sent_actions(w) == ["send_invoice"]

    assert pay(w, "evt_d", 0, manila(2027, 1, 18), kind="payment.disputed") == "review"
    with pytest.raises(PermissionError):
        clear_dispute(w.store, "inv_48", actor="user_other", now=manila(2027, 1, 18, 9))
    clear_dispute(w.store, "inv_48", actor=OWNER, now=manila(2027, 1, 18, 10))
    assert not w.store.state.invoices["inv_48"].disputed
    w.engine.set_paused(w.assignment, False, actor=OWNER, now=manila(2027, 1, 18, 10))
    w.engine.run_due("w1", manila(2027, 1, 19, 9, 1))
    assert sent_actions(w) == ["send_invoice", "send_reminder"]


def ack_world() -> World:
    rule = example_rule()
    return build(rule.model_copy(update={"policy": rule.policy.model_copy(update={
        "acknowledge_payment": True})}))


# Owner-only ledger action: membership is checked, not just the workspace id.
def test_only_workspace_owners_record_offline_payments() -> None:
    w = build()
    with pytest.raises(PermissionError):
        record_owner_payment(w.store, workspace_id="ws_horizon", invoice_id="inv_48",
                             amount_minor=1, reference="bank-1", actor="user_other",
                             now=manila(2027, 1, 16))
    record_owner_payment(w.store, workspace_id="ws_horizon", invoice_id="inv_48",
                         amount_minor=2_500_000, reference="bank-1", actor=OWNER,
                         now=manila(2027, 1, 16))
    assert paid_minor(w.store.state, "inv_48") == 2_500_000


def test_payment_portal_creation_requires_membership() -> None:
    w = build()
    with pytest.raises(PermissionError):
        create_portal_link(w.store, workspace_id="ws_horizon", invoice_id="inv_48",
                           now=manila(2027, 1, 16), actor="user_other")
    assert len(w.store.state.portal_links) == 1


def test_offline_overpayment_preserves_credit_and_rejects_duplicates() -> None:
    w = build()
    now = manila(2027, 1, 16)
    record_owner_payment(w.store, workspace_id="ws_horizon", invoice_id="inv_48",
                         amount_minor=2_500_001, reference="bank-1", actor=OWNER, now=now)
    with pytest.raises(ValueError, match="already recorded"):
        record_owner_payment(w.store, workspace_id="ws_horizon", invoice_id="inv_48",
                             amount_minor=2_500_001, reference="bank-1", actor=OWNER, now=now)
    assert paid_minor(w.store.state, "inv_48") == 2_500_000
    credits = [row["excess_minor"] for row in w.store.state.allocations if row["kind"] == "credit"]
    assert credits == [1]


# 5. The acknowledgment honours opt-out and suppression and never reopens the workflow.
def test_acknowledgment_respects_recipient_checks_and_keeps_workflow_closed() -> None:
    w = ack_world()
    with w.store.transaction() as s:
        s.clients["cl_atlas"].opted_out = True
    pay(w, "evt_1", 2_500_000, manila(2027, 1, 16, 12))
    w.engine.run_due("w1", manila(2027, 1, 16, 12, 1))
    assert w.mail.calls == 0
    ack = next(j for j in w.store.state.jobs.values() if j.action == "send_acknowledgment")
    assert ack.state == "skipped" and "recipient" in ack.reason
    assignment = w.store.state.assignments[w.assignment]
    assert (assignment.status, assignment.stop_reason) == ("completed", "paid")

    w2 = ack_world()
    pay(w2, "evt_1", 2_500_000, manila(2027, 1, 16, 12))
    w2.engine.run_due("w1", manila(2027, 1, 16, 12, 1))
    assert w2.mail.calls == 1
    a2 = w2.store.state.assignments[w2.assignment]
    assert (a2.status, a2.stop_reason) == ("completed", "paid")


# 6. The "provider never saw it" retry path is bounded like every other transport retry.
def test_not_found_after_ambiguous_send_is_bounded() -> None:
    w = build()
    w.mail.script = [Ambiguous("connection reset before provider response")] * 20
    t = manila(2027, 1, 17, 9, 1)
    for _ in range(12):
        w.engine.run_due("w1", t)
        t += timedelta(hours=1)
    job = step0(w)
    assert job.state == "dead_letter" and job.transport_attempts == 5
    assert w.mail.calls == 5


# 6b. The in-memory store enforces the SQL CHECK constraints it claims to mirror.
def test_store_rejects_lease_and_attempt_states_sql_would_reject() -> None:
    w = build()
    with pytest.raises(Conflict), w.store.transaction() as s:
        next(iter(s.jobs.values())).state = "leased"  # leased without an owner
    with pytest.raises(Conflict), w.store.transaction() as s:
        job = next(iter(s.jobs.values()))
        job.state, job.lease_owner = "skipped", "w1"  # terminal but still leased
        job.lease_until = manila(2027, 1, 17)
    with pytest.raises(Conflict), w.store.transaction() as s:
        next(iter(s.jobs.values())).lease_owner = "w1"  # owner without an expiry
    with pytest.raises(Conflict), w.store.transaction() as s:
        next(iter(s.jobs.values())).transport_attempts = 6


# 8. A payment for a void invoice is never applied automatically.
def test_payment_on_void_invoice_routes_to_review() -> None:
    w = build()
    with w.store.transaction() as s:
        s.invoices["inv_48"].lifecycle = "void"
    assert pay(w, "evt_1", 2_500_000, manila(2027, 1, 18)) == "review"
    assert paid_minor(w.store.state, "inv_48") == 0


# 9. Malformed signature headers are signature errors (401), never crashes (500).
@pytest.mark.parametrize(("stamp", "sig"), [
    ("99999999999999999999", "0" * 64),  # OverflowError in fromtimestamp
    ("²", "0" * 64),  # str.isdigit() accepts it, int() rejects it
    ("now", "é" * 64),  # compare_digest raises TypeError on non-ASCII text
    ("now", "G" * 64),  # not hexadecimal
])
def test_malformed_signature_headers_raise_signature_error(stamp: str, sig: str) -> None:
    w = build()
    at = manila(2027, 1, 18)
    body = event_body(w, "evt_x", "payment.paid", 1, at=at)
    t = str(int(at.timestamp())) if stamp == "now" else stamp
    with pytest.raises(SignatureError):
        w.payments.verify({"Vayad-Signature": f"t={t},v1={sig}"}, body, at)


@pytest.mark.parametrize("body", [
    b"{",
    b'{"type":[]}',
    b'{"type":"payment.paid","amount_minor":9223372036854775808}',
    (b'{"type":"payment.paid","amount_minor":1,"id":"evt","payment_id":"pay",'
     b'"reference":"fixture","currency":"PHP","occurred_at":"yesterday","merchant_id":"merch"}'),
])
def test_signed_sandbox_events_require_valid_payloads(body: bytes) -> None:
    w = build()
    at = manila(2027, 1, 18)
    with pytest.raises(SignatureError):
        w.payments.verify({"Vayad-Signature": w.payments.sign(body, at)}, body, at)
