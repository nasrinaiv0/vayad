import json
from unittest.mock import Mock
from uuid import UUID

import pytest

from services.api.maya import (
    MAYA_SANDBOX_PAYMENTS,
    MayaCheckoutRegistration,
    MayaNotConfirmed,
    MayaSandbox,
)
from services.api.payments import reconcile, token_hash

from .fixtures import MERCHANTS, build, manila

PAYMENT = UUID("98200000-0000-4000-8000-000000000001")
NOW = manila(2027, 1, 17)


def inquiry(**changes: object) -> bytes:
    return json.dumps({"id": str(PAYMENT), "amount": "200.00", "currency": "PHP", "isPaid": True,
                       "status": "PAYMENT_SUCCESS", "requestReferenceNumber": "synthetic-ref",
                       "updatedAt": NOW.isoformat()} | changes).encode()


def test_maya_inquiry_binds_verified_payment_and_replays_safely() -> None:
    world = build(total_minor=20_000)
    transport = Mock()
    transport.get.return_value = (200, inquiry())
    provider = MayaSandbox(merchant_id=MERCHANTS["ws_horizon"], merchant_secret="fixture_credential",
                           checkouts={PAYMENT: MayaCheckoutRegistration(
                               "synthetic-ref", token_hash(world.token), 20_000,
                           )}, transport=transport)
    event = provider.confirm(json.dumps({"id": str(PAYMENT), "amount": "0.01", "isPaid": False}).encode())
    assert event.amount_minor == 20_000
    assert transport.get.call_args.args == (f"{MAYA_SANDBOX_PAYMENTS}/{PAYMENT}",)
    assert reconcile(world.store, event, merchants=MERCHANTS, now=NOW) == "applied"
    replay = provider.confirm(json.dumps({"id": str(PAYMENT)}).encode())
    assert reconcile(world.store, replay, merchants=MERCHANTS, now=NOW) == "duplicate"
    assert len(world.store.state.allocations) == 1


def test_maya_unregistered_checkout_never_reaches_the_inquiry_transport() -> None:
    transport = Mock()
    provider = MayaSandbox(merchant_id="fixture", merchant_secret="fixture_key",
                           checkouts={}, transport=transport)
    with pytest.raises(MayaNotConfirmed):
        provider.confirm(json.dumps({"id": str(PAYMENT), "isPaid": True}).encode())
    transport.get.assert_not_called()


@pytest.mark.parametrize("changes", [
    {"isPaid": False}, {"status": "PAYMENT_PROCESSING"}, {"currency": "USD"},
    {"requestReferenceNumber": "another-ref"}, {"amount": "200.001"}, {"amount": "0.01"},
])
def test_maya_provider_response_must_confirm_the_exact_registered_payment(changes: dict[str, object]) -> None:
    transport = Mock()
    transport.get.return_value = (200, inquiry(**changes))
    provider = MayaSandbox(merchant_id="fixture", merchant_secret="fixture_key", transport=transport,
                           checkouts={PAYMENT: MayaCheckoutRegistration("synthetic-ref", "a" * 64, 20_000)})
    with pytest.raises(MayaNotConfirmed):
        provider.confirm(json.dumps({"id": str(PAYMENT), "isPaid": True}).encode())


def test_ambiguous_maya_callback_and_inquiry_are_rejected() -> None:
    transport = Mock()
    transport.get.return_value = (200, inquiry())
    provider = MayaSandbox(merchant_id="fixture", merchant_secret="fixture_key", transport=transport,
                           checkouts={PAYMENT: MayaCheckoutRegistration("synthetic-ref", "a" * 64, 20_000)})
    callback = json.dumps({"id": str(PAYMENT)}).encode()
    with pytest.raises(MayaNotConfirmed):
        provider.confirm(b'{"id":"other",' + callback[1:])
    transport.get.assert_not_called()
    transport.get.return_value = (200, b'{"isPaid":false,' + inquiry()[1:])
    with pytest.raises(MayaNotConfirmed):
        provider.confirm(callback)
