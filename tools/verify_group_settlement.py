"""Verify payment authenticity, reconciliation and replay in the disposable database."""
import json
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from hashlib import sha256
from threading import Barrier
from unittest.mock import Mock

import psycopg

from services.api.group_settlement import reconcile_maya, reconcile_paymongo
from services.api.maya import MayaCheckoutRegistration, MayaSandbox
from services.api.payments import SignatureError
from services.api.paymongo import PayMongoSandbox, RegisteredCheckout
from services.api.tests.fixtures import SECRET
from services.api.tests.test_maya import PAYMENT, inquiry
from services.api.tests.test_paymongo import AMOUNT, paid_fixture, signed

DB = "vayad_snapshot_rehearsal"
MARKER = sha256(b"group-settlement-fixture-portal").hexdigest()


def paymongo(merchant: str = "fixture-paymongo-merchant") -> PayMongoSandbox:
    return PayMongoSandbox(merchant_id=merchant, webhook_secrets=(SECRET,),
                            checkouts={"cs_fixture": RegisteredCheckout("ORDER-fixture", MARKER, AMOUNT)})


def dated_fixture(at: datetime, *, paid_id: str = "pay_fixture", event_id: str = "evt_fixture") -> bytes:
    body = json.loads(paid_fixture(paid_id=paid_id, event_id=event_id))
    body["data"]["attributes"]["created_at"] = int(at.timestamp())
    return json.dumps(body).encode()


def main() -> None:
    now = datetime.now(UTC)
    event = dated_fixture(now)
    headers = {"Paymongo-Signature": signed(event, now)}
    with psycopg.connect(dbname=DB, autocommit=True) as db:
        try:
            reconcile_paymongo(db, paymongo(), headers, event+b" ", now)
        except SignatureError:
            pass
        else:
            raise AssertionError("A modified payment notification was accepted")
        assert reconcile_paymongo(db, paymongo("other-paymongo-merchant"), headers, event, now) == "rejected"
        prior = dated_fixture(now - timedelta(minutes=10))
        assert reconcile_paymongo(db, paymongo(), {"Paymongo-Signature": signed(prior, now)}, prior, now) == "rejected"

    start = Barrier(2)

    def worker() -> str:
        with psycopg.connect(dbname=DB, autocommit=True) as db:
            start.wait(timeout=10)
            return reconcile_paymongo(db, paymongo(), headers, event, now)

    with ThreadPoolExecutor(max_workers=2) as pool:
        tasks = [pool.submit(worker), pool.submit(worker)]
        assert sorted(task.result(timeout=20) for task in tasks) == ["applied", "duplicate"]
    with psycopg.connect(dbname=DB, autocommit=True) as db:
        changed = dated_fixture(now, paid_id="pay_conflict")
        for _ in range(2):
            assert reconcile_paymongo(db, paymongo(), {"Paymongo-Signature": signed(changed, now)}, changed, now) == "review"

        # A new event ID must not allow the same checkout to pay a second time.
        # A genuinely different charge needs merchant review, not another allocation.
        conflict = dated_fixture(now, event_id="evt_second", paid_id="pay_second")
        assert reconcile_paymongo(db, paymongo(), {"Paymongo-Signature": signed(conflict, now)},
                                  conflict, now) == "review"
        duplicate = dated_fixture(now, event_id="evt_retry")
        assert reconcile_paymongo(db, paymongo(), {"Paymongo-Signature": signed(duplicate, now)},
                                  duplicate, now) == "duplicate"

    # A checkout callback's claimed amount and paid flag are ignored. The captured
    # request transport confirms the amount against the registered fictional payment.
    transport = Mock()
    transport.get.return_value = (200, inquiry(updatedAt=now.isoformat()))
    maya = MayaSandbox(merchant_id="fixture-maya-merchant", merchant_secret="fixture_key",
                       checkouts={PAYMENT: MayaCheckoutRegistration("synthetic-ref", MARKER, 20_000)},
                       transport=transport)
    with psycopg.connect(dbname=DB, autocommit=True) as db:
        callback = json.dumps({"id": str(PAYMENT), "amount": "0.01", "isPaid": False}).encode()
        assert reconcile_maya(db, maya, callback) == "review"  # 10,000 unapplied excess
        assert reconcile_maya(db, maya, callback) == "duplicate"
    print("Provider verification, cross-tenant rejection, concurrent settlement and replay passed.")


if __name__ == "__main__":
    main()
