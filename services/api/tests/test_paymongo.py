import hashlib
import hmac
import json
from datetime import datetime, timedelta

import pytest

from services.api.payments import SignatureError, reconcile, token_hash
from services.api.paymongo import PayMongoSandbox, RegisteredCheckout

from .fixtures import MERCHANTS, SECRET, build, manila

AT = manila(2027, 1, 17)
AMOUNT = 20_000


def paid_fixture(*, session: str = "cs_fixture", reference: str = "ORDER-fixture",
                 amount: int = AMOUNT, livemode: bool = False, intent: str = "pi_fixture",
                 paid_id: str = "pay_fixture", event_id: str = "evt_fixture") -> bytes:
    return json.dumps({"data": {"id": event_id, "type": "event", "attributes": {
        "type": "checkout_session.payment.paid", "livemode": livemode, "created_at": int(AT.timestamp()),
        "data": {"id": session, "type": "checkout_session", "attributes": {
            "reference_number": reference,
            "payment_intent": {"id": "pi_fixture", "type": "payment_intent", "attributes": {
                "amount": AMOUNT, "currency": "PHP", "status": "succeeded",
            }},
            "payments": [{"id": paid_id, "type": "payment", "attributes": {
                "amount": amount, "currency": "PHP", "status": "paid", "payment_intent_id": intent,
            }}],
        }},
    }}}).encode()


def signed(body: bytes, at: datetime = AT) -> str:
    stamp = str(int(at.timestamp()))
    signature = hmac.new(SECRET, stamp.encode() + b"." + body, hashlib.sha256).hexdigest()
    return f"t={stamp},te={signature},li="


def test_registered_test_mode_checkout_reconciles_once() -> None:
    world = build(total_minor=AMOUNT)
    provider = PayMongoSandbox(merchant_id=MERCHANTS["ws_horizon"], webhook_secrets=(SECRET,),
                               checkouts={"cs_fixture": RegisteredCheckout(
                                   "ORDER-fixture", token_hash(world.token), AMOUNT,
                               )})
    for event_id, outcome in (("evt_fixture", "applied"), ("evt_fixture", "duplicate"),
                              ("evt_duplicate", "duplicate")):
        body = paid_fixture(event_id=event_id)
        event = provider.verify({"Paymongo-Signature": signed(body)}, body, AT)
        assert reconcile(world.store, event, merchants=MERCHANTS, now=AT) == outcome
    assert len(world.store.state.allocations) == 1
    assert world.store.state.allocations[0]["amount_minor"] == AMOUNT


def test_sandbox_checkout_does_not_accept_unregistered_or_mismatched_payments() -> None:
    provider = PayMongoSandbox(merchant_id="merchant_fixture", webhook_secrets=(SECRET,),
                               checkouts={"cs_fixture": RegisteredCheckout("ORDER-fixture", "a" * 64, AMOUNT)})
    for body in (paid_fixture(session="cs_other"), paid_fixture(reference="ORDER-other"),
                 paid_fixture(amount=AMOUNT + 1), paid_fixture(intent="pi_other"), paid_fixture(livemode=True)):
        with pytest.raises(SignatureError):
            provider.verify({"Paymongo-Signature": signed(body)}, body, AT)


def test_webhook_signature_uses_exact_bytes_and_rejects_stale_or_ambiguous_headers() -> None:
    provider = PayMongoSandbox(merchant_id="merchant_fixture", webhook_secrets=(SECRET,), checkouts={})
    body = paid_fixture()
    sig = signed(body)
    for headers, raw in (
        ({"Paymongo-Signature": sig}, body + b" "),
        ({"Paymongo-Signature": signed(body, AT - timedelta(minutes=6))}, body),
        ({"Paymongo-Signature": sig + ",te=" + "a" * 64}, body),
        ({"Paymongo-Signature": sig, "paymongo-signature": sig}, body),
        ({"Paymongo-Signature": sig + "a" * 64}, body),
        ({"Paymongo-Signature": signed(body)}, b" " * 65537),
    ):
        with pytest.raises(SignatureError):
            provider.verify(headers, raw, AT)


def test_a_second_payment_for_one_registered_checkout_needs_review() -> None:
    world = build(total_minor=2 * AMOUNT)
    provider = PayMongoSandbox(merchant_id=MERCHANTS["ws_horizon"], webhook_secrets=(SECRET,),
                               checkouts={"cs_fixture": RegisteredCheckout(
                                   "ORDER-fixture", token_hash(world.token), AMOUNT,
                               )})
    for event_id, payment_id, result in (("evt_1", "pay_A", "applied"), ("evt_2", "pay_B", "review"),
                                         ("evt_3", "pay_A", "duplicate")):
        body = paid_fixture(event_id=event_id, paid_id=payment_id)
        verified = provider.verify({"Paymongo-Signature": signed(body)}, body, AT)
        assert reconcile(world.store, verified, merchants=MERCHANTS, now=AT) == result
    assert len(world.store.state.allocations) == 1
    assert world.store.state.assignments[world.assignment].status == "active"


def test_a_valid_signature_does_not_make_ambiguous_checkout_json_safe() -> None:
    provider = PayMongoSandbox(merchant_id="merchant", webhook_secrets=(SECRET,),
                               checkouts={"cs_fixture": RegisteredCheckout("ORDER-fixture", "a" * 64, AMOUNT)})
    for body in (paid_fixture().replace(b'"livemode":', b'"livemode": true, "livemode":'),
                 b'{"extra":Infinity,' + paid_fixture()[1:]):
        with pytest.raises(SignatureError):
            provider.verify({"Paymongo-Signature": signed(body)}, body, AT)
