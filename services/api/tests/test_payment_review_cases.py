"""Payment cases from the independent accounting review: holds, payment identity, event order."""
from __future__ import annotations

import json
from datetime import datetime

import pytest

from services.api.payments import (
    HmacSignedProvider,
    SignatureError,
    clear_dispute,
    create_portal_link,
    paid_minor,
    reconcile,
    record_owner_payment,
    reject_proof,
    submit_proof,
    token_hash,
)
from services.api.store import Assignment, Client, Invoice

from .fixtures import MERCHANTS, OWNER, SECRET, World, build, event_body, manila
from .test_automation import pay, sent_actions

AT = manila(2027, 1, 16)
OTHER_MERCHANTS = {**MERCHANTS, "ws_other": "merchant_fixture_2"}


def workflow(w: World) -> Assignment:
    return w.store.state.assignments[w.assignment]


def proof(w: World, at: datetime = AT) -> str:
    return submit_proof(w.store, w.token, note_text="Transfer (fictional)", now=at)


def owner_payment(w: World, amount: int, **proof_id: str) -> None:
    record_owner_payment(w.store, workspace_id="ws_horizon", invoice_id="inv_48",
                         amount_minor=amount, reference="bank-1", actor=OWNER, now=AT, **proof_id)


# ---- Case 1: overlapping holds ---------------------------------------------------------------

def test_rejecting_a_proof_keeps_the_dispute_hold_until_an_explicit_resume() -> None:
    w = build()
    pending = proof(w)
    assert pay(w, "evt_d", 0, AT, kind="payment.disputed") == "review"
    reject_proof(w.store, pending, actor=OWNER, now=AT)
    assert (workflow(w).status, workflow(w).stop_reason) == ("paused", "dispute")

    clear_dispute(w.store, "inv_48", actor=OWNER, now=AT)
    assert workflow(w).status == "paused"
    w.engine.run_due("w1", manila(2027, 1, 17, 9, 1))
    assert w.mail.calls == 0

    w.engine.set_paused(w.assignment, False, actor=OWNER, now=manila(2027, 1, 17, 10))
    w.engine.run_due("w1", manila(2027, 1, 17, 10, 1))
    assert sent_actions(w) == ["send_invoice"]  # held through the review, not lost


def test_clearing_a_dispute_first_still_needs_an_explicit_resume() -> None:
    w = build()
    pay(w, "evt_d", 0, AT, kind="payment.disputed")
    pending = proof(w)
    clear_dispute(w.store, "inv_48", actor=OWNER, now=AT)
    reject_proof(w.store, pending, actor=OWNER, now=AT)
    assert workflow(w).status == "paused"


def test_rejecting_a_proof_keeps_an_owner_pause() -> None:
    w = build()
    pending = proof(w)
    w.engine.set_paused(w.assignment, True, actor=OWNER, now=AT)
    reject_proof(w.store, pending, actor=OWNER, now=AT)
    assert (workflow(w).status, workflow(w).stop_reason) == ("paused", "owner")


def test_rejecting_a_proof_keeps_a_revoked_connection_hold() -> None:
    w = build()
    pending = proof(w)
    w.engine.revoke_connection("conn_1", actor=OWNER, now=AT)
    reject_proof(w.store, pending, actor=OWNER, now=AT)
    assert (workflow(w).status, workflow(w).stop_reason) == ("paused", "connection revoked")


def test_rejecting_a_proof_waits_for_an_unsettled_provider_payment() -> None:
    w = build()
    pending = proof(w)
    pay(w, "evt_p", 500_000, AT, kind="payment.pending")
    reject_proof(w.store, pending, actor=OWNER, now=AT)
    assert (workflow(w).status, workflow(w).stop_reason) == ("paused", "payment pending")


@pytest.mark.parametrize("due", ["dispute", "proof", "payment", "connection"])
def test_resume_is_refused_while_a_review_is_still_due(due: str) -> None:
    w = build()
    w.engine.set_paused(w.assignment, True, actor=OWNER, now=AT)
    if due == "dispute":
        pay(w, "evt_d", 0, AT, kind="payment.disputed")
    elif due == "proof":
        proof(w)
    elif due == "payment":
        pay(w, "evt_p", 500_000, AT, kind="payment.pending")
    else:
        w.engine.revoke_connection("conn_1", actor=OWNER, now=AT)
    with pytest.raises(ValueError, match="review"):
        w.engine.set_paused(w.assignment, False, actor=OWNER, now=AT)
    assert (workflow(w).status, workflow(w).stop_reason) == ("paused", "owner")


def test_a_small_offline_payment_never_approves_an_unrelated_proof() -> None:
    w = build()
    pending = proof(w)
    owner_payment(w, 1)
    assert w.store.state.proofs[pending]["status"] == "pending_review"
    assert (workflow(w).status, workflow(w).stop_reason) == ("paused", "proof_pending")
    assert paid_minor(w.store.state, "inv_48") == 1


def test_an_offline_payment_approves_only_the_proof_the_owner_names() -> None:
    w = build()
    first, second = proof(w), proof(w)
    owner_payment(w, 500_000, proof_id=first)
    assert w.store.state.proofs[first]["status"] == "accepted"
    assert w.store.state.proofs[second]["status"] == "pending_review"
    assert workflow(w).status == "paused"
    reject_proof(w.store, second, actor=OWNER, now=AT)
    assert workflow(w).status == "active"


@pytest.mark.parametrize("problem", ["unknown", "reviewed", "other invoice"])
def test_an_offline_payment_refuses_a_proof_it_cannot_settle(problem: str) -> None:
    w = build()
    pending = proof(w)
    if problem == "reviewed":
        reject_proof(w.store, pending, actor=OWNER, now=AT)
    elif problem == "other invoice":
        with w.store.transaction() as s:
            s.proofs[pending]["invoice_id"] = "inv_49"
    with pytest.raises(ValueError, match="proof"):
        owner_payment(w, 500_000, proof_id="missing" if problem == "unknown" else pending)
    assert paid_minor(w.store.state, "inv_48") == 0


# ---- Case 2: a payment is identified by provider, merchant and payment ID --------------------

def test_two_providers_can_reuse_a_payment_id_and_event_id() -> None:
    w = build()
    second = HmacSignedProvider("sandbox-two", [SECRET])

    def deliver(event_id: str, kind: str, amount: int) -> str:
        body = event_body(w, event_id, kind, amount, at=AT)
        event = second.verify({"Vayad-Signature": second.sign(body, AT)}, body, AT)
        return reconcile(w.store, event, merchants=MERCHANTS, now=AT)

    assert pay(w, "evt_1", 500_000, AT) == "applied"
    assert deliver("evt_1", "payment.paid", 700_000) == "applied"
    assert paid_minor(w.store.state, "inv_48") == 1_200_000

    # More than the first provider's payment holds, so only the second can cover it.
    assert deliver("evt_2", "payment.refunded", 700_000) == "review"
    assert paid_minor(w.store.state, "inv_48") == 500_000
    assert pay(w, "evt_2", 500_000, AT, kind="payment.refunded") == "review"
    assert paid_minor(w.store.state, "inv_48") == 0


def test_two_merchants_can_reuse_a_payment_id_and_event_id() -> None:
    w = build()
    with w.store.transaction() as s:
        s.clients["cl_other"] = Client("cl_other", "ws_other", "Other client", "ap@other.example")
        s.invoices["inv_o"] = Invoice("inv_o", "ws_other", "cl_other", "INV-0001", "PHP", 900_000,
                                      manila(2027, 1, 6).date(), manila(2027, 1, 20).date())
    other = World(w.store, w.engine, w.mail, w.payments,
                  create_portal_link(w.store, workspace_id="ws_other", invoice_id="inv_o",
                                     now=AT, actor="user_other"), w.version, w.assignment)

    def deliver(event_id: str, kind: str, amount: int) -> str:
        body = event_body(other, event_id, kind, amount, at=AT, merchant="merchant_fixture_2")
        event = w.payments.verify({"Vayad-Signature": w.payments.sign(body, AT)}, body, AT)
        assert event.portal_reference == token_hash(other.token)
        return reconcile(w.store, event, merchants=OTHER_MERCHANTS, now=AT)

    assert pay(w, "evt_1", 500_000, AT) == "applied"
    assert deliver("evt_1", "payment.paid", 400_000) == "applied"
    assert deliver("evt_2", "payment.refunded", 400_000) == "review"
    assert paid_minor(w.store.state, "inv_o") == 0
    assert paid_minor(w.store.state, "inv_48") == 500_000


def test_an_owner_reference_cannot_collide_with_a_provider_payment_id() -> None:
    w = build()
    owner_payment(w, 500_000)
    assert pay(w, "evt_1", 700_000, AT, payment_id="owner:ws_horizon:bank-1") == "applied"
    assert paid_minor(w.store.state, "inv_48") == 1_200_000


# ---- Case 3: a refund that arrives before its payment ----------------------------------------

def test_an_early_refund_stays_in_review_and_reverses_once_the_payment_arrives() -> None:
    w = build()
    assert pay(w, "evt_r", 200_000, AT, kind="payment.refunded") == "review"
    assert pay(w, "evt_r", 200_000, AT, kind="payment.refunded") == "review"  # nothing reversed yet
    assert paid_minor(w.store.state, "inv_48") == 0
    assert len([e for e in w.store.state.activity if e.kind == "payment.review"]) == 1

    assert pay(w, "evt_1", 500_000, AT) == "review"
    assert paid_minor(w.store.state, "inv_48") == 300_000

    assert pay(w, "evt_r", 200_000, AT, kind="payment.refunded") == "duplicate"
    assert pay(w, "evt_1", 500_000, AT) == "duplicate"
    assert paid_minor(w.store.state, "inv_48") == 300_000


@pytest.mark.parametrize("paid", [500_000, 2_500_000, 3_000_000])
def test_refund_order_does_not_change_the_ledger(paid: int) -> None:
    early, in_order = build(), build()
    pay(early, "evt_r", 200_000, AT, kind="payment.refunded")
    pay(early, "evt_1", paid, AT)
    pay(in_order, "evt_1", paid, AT)
    pay(in_order, "evt_r", 200_000, AT, kind="payment.refunded")
    assert early.store.state.allocations == in_order.store.state.allocations
    assert early.store.state.payments == in_order.store.state.payments
    assert (workflow(early).status, workflow(early).stop_reason) == (
        workflow(in_order).status, workflow(in_order).stop_reason)


def test_an_early_refund_waits_while_the_payment_is_only_pending() -> None:
    w = build()
    pay(w, "evt_p", 500_000, AT, kind="payment.pending")
    assert pay(w, "evt_r", 500_000, AT, kind="payment.refunded") == "review"
    assert pay(w, "evt_1", 500_000, AT) == "review"
    assert paid_minor(w.store.state, "inv_48") == 0


def test_an_early_refund_larger_than_its_payment_is_never_reported_as_done() -> None:
    w = build()
    pay(w, "evt_r", 600_000, AT, kind="payment.refunded")
    assert pay(w, "evt_1", 500_000, AT) == "review"
    assert paid_minor(w.store.state, "inv_48") == 500_000
    assert pay(w, "evt_r", 600_000, AT, kind="payment.refunded") == "review"
    assert paid_minor(w.store.state, "inv_48") == 500_000


def test_an_early_refund_never_reverses_a_different_payment() -> None:
    w = build()
    pay(w, "evt_r", 200_000, AT, kind="payment.refunded", payment_id="pay_unknown")
    assert pay(w, "evt_1", 500_000, AT) == "applied"
    assert paid_minor(w.store.state, "inv_48") == 500_000


# ---- One refund reported under several event IDs ---------------------------------------------

def refund(w: World, event_id: str, amount: int, refund_id: str, **kw: str) -> str:
    return pay(w, event_id, amount, AT, kind="payment.refunded", refund_id=refund_id, **kw)


def test_one_refund_under_two_event_ids_reverses_once() -> None:
    w = build()
    pay(w, "evt_1", 500_000, AT)
    assert refund(w, "evt_r1", 200_000, "ref_1") == "review"
    assert refund(w, "evt_r2", 200_000, "ref_1") == "duplicate"
    assert paid_minor(w.store.state, "inv_48") == 300_000


def test_two_refunds_of_the_same_amount_both_apply() -> None:
    w = build()
    pay(w, "evt_1", 500_000, AT)
    refund(w, "evt_r1", 200_000, "ref_1")
    assert refund(w, "evt_r2", 200_000, "ref_2") == "review"
    assert paid_minor(w.store.state, "inv_48") == 100_000


def test_an_early_refund_under_two_event_ids_reverses_once_the_payment_arrives() -> None:
    w = build()
    for _ in range(2):  # neither delivery nor replay may hide the missing reversal
        assert refund(w, "evt_r1", 200_000, "ref_1") == "review"
        assert refund(w, "evt_r2", 200_000, "ref_1") == "review"
    assert pay(w, "evt_1", 500_000, AT) == "review"
    assert paid_minor(w.store.state, "inv_48") == 300_000
    assert refund(w, "evt_r2", 200_000, "ref_1") == "duplicate"
    assert paid_minor(w.store.state, "inv_48") == 300_000


@pytest.mark.parametrize("changed", ["amount", "payment"])
def test_a_refund_id_with_different_details_changes_nothing_and_stays_in_review(changed: str) -> None:
    w = build()
    pay(w, "evt_1", 500_000, AT)
    pay(w, "evt_2", 400_000, AT, payment_id="pay_2")
    refund(w, "evt_r1", 200_000, "ref_1")
    before = list(w.store.state.allocations)
    for _ in range(2):
        if changed == "amount":
            assert refund(w, "evt_r2", 250_000, "ref_1") == "review"
        else:
            assert refund(w, "evt_r2", 200_000, "ref_1", payment_id="pay_2") == "review"
    assert w.store.state.allocations == before


def test_a_refund_id_is_only_unique_within_one_provider() -> None:
    w = build()
    second = HmacSignedProvider("sandbox-two", [SECRET])
    pay(w, "evt_1", 500_000, AT)
    refund(w, "evt_r1", 200_000, "ref_1")
    for event_id, kind, extra in (("evt_1", "payment.paid", {}),
                                  ("evt_r1", "payment.refunded", {"refund_id": "ref_1"})):
        body = event_body(w, event_id, kind, 300_000, at=AT, **extra)
        event = second.verify({"Vayad-Signature": second.sign(body, AT)}, body, AT)
        reconcile(w.store, event, merchants=MERCHANTS, now=AT)
    assert paid_minor(w.store.state, "inv_48") == 300_000


@pytest.mark.parametrize("value", ["", "r" * 129, 7, None])
def test_a_malformed_refund_id_is_refused(value: object) -> None:
    w = build()
    body = json.dumps({**json.loads(event_body(w, "evt_r", "payment.refunded", 1, at=AT)),
                       "refund_id": value}).encode()
    with pytest.raises(SignatureError):
        w.payments.verify({"Vayad-Signature": w.payments.sign(body, AT)}, body, AT)


@pytest.mark.parametrize(("kind", "amount", "changes"), [
    ("payment.paid", 500_001, {}),
    ("payment.paid", 500_000, {"currency": "USD"}),
    ("payment.paid", 500_000, {"payment_id": "other_payment"}),
    ("payment.refunded", 500_000, {"refund_id": "other_refund"}),
    ("payment.disputed", 500_000, {}),
])
def test_changed_event_is_flagged_once_without_overwriting_the_original(
    kind: str, amount: int, changes: dict[str, str],
) -> None:
    w = build()
    assert pay(w, "evt_original", 500_000, AT) == "applied"
    for _ in range(2):
        assert pay(w, "evt_original", amount, AT, kind=kind, **changes) == "review"
    assert pay(w, "evt_original", 500_000, AT) == "duplicate"
    assert paid_minor(w.store.state, "inv_48") == 500_000
    assert len(w.store.state.allocations) == 1
    assert not w.store.state.invoices["inv_48"].disputed
    conflicts = [a for a in w.store.state.audit if a["action"] == "payment.replay_conflict"]
    assert len(conflicts) == 1 and conflicts[0]["workspace_id"] == "ws_horizon"
    assert all(value not in str(conflicts) for value in ("evt_original", "other_payment", w.token))


def test_changed_refund_event_id_cannot_reverse_twice_or_hide_a_conflict() -> None:
    w = build()
    assert pay(w, "original", 500_000, AT) == "applied"
    assert refund(w, "event", 100_000, "refund_a") == "review"
    assert refund(w, "event", 100_000, "refund_b") == "review"
    assert refund(w, "event", 100_000, "refund_a") == "duplicate"
    assert paid_minor(w.store.state, "inv_48") == 400_000


def test_second_paid_amount_for_the_same_payment_is_not_an_exact_duplicate() -> None:
    w = build()
    assert pay(w, "first", 500_000, AT) == "applied"
    assert pay(w, "second", 500_001, AT) == "review"
    assert paid_minor(w.store.state, "inv_48") == 500_000
    assert w.store.state.activity[-1].kind == "payment.review"


@pytest.mark.parametrize("late", ["payment.pending", "payment.failed"])
def test_late_attempt_updates_do_not_report_a_paid_invoice_as_failed_or_pending(late: str) -> None:
    w = build()
    assert pay(w, "original", 500_000, AT) == "applied"
    activity = list(w.store.state.activity)
    assert pay(w, "late", 500_000, AT, kind=late) == "duplicate"
    assert w.store.state.activity == activity
    assert paid_minor(w.store.state, "inv_48") == 500_000


def test_pending_after_failure_cannot_reopen_a_hold_but_payment_can_still_be_verified() -> None:
    w = build()
    assert pay(w, "failure", 500_000, AT, kind="payment.failed") == "recorded"
    assert pay(w, "late", 500_000, AT, kind="payment.pending") == "duplicate"
    pending = proof(w)
    reject_proof(w.store, pending, actor=OWNER, now=AT)
    assert workflow(w).status == "active"
    assert pay(w, "paid", 500_000, AT) == "applied"
    assert paid_minor(w.store.state, "inv_48") == 500_000


def test_ambiguous_signed_event_is_refused_before_it_can_change_the_ledger() -> None:
    w = build()
    valid = event_body(w, "evt", "payment.paid", 500_000, at=AT)
    for prefix in (b'{"amount_minor":1,', b'{"metadata":{"id":1,"id":2},', b'{"x":NaN,'):
        body = prefix + valid[1:]
        with pytest.raises(SignatureError):
            w.payments.verify({"Vayad-Signature": w.payments.sign(body, AT)}, body, AT)


def test_duplicate_signature_fields_are_refused_even_if_the_final_signature_is_valid() -> None:
    w = build()
    body = event_body(w, "evt", "payment.paid", 500_000, at=AT)
    signature = w.payments.sign(body, AT)
    for headers in ({"Vayad-Signature": "t=1," + signature},
                    {"Vayad-Signature": "v1=invalid," + signature},
                    {"vayad-signature": "bad", "Vayad-Signature": signature}):
        with pytest.raises(SignatureError):
            w.payments.verify(headers, body, AT)
