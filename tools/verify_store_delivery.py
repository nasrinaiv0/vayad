"""End-to-end delivery with generated users in a local disposable database, no real orders."""
import base64
import json
import os
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from pathlib import Path
from threading import Barrier
from unittest.mock import patch

import psycopg
from cryptography.hazmat.primitives.asymmetric import rsa

from services.api.play_billing import PlaySandbox
from services.api.provider_http import ProviderTransportError
from services.api.store_config import PlaySetup
from services.api.store_delivery import Channel, Database, StoreLedger
from services.api.store_lifecycle import Observation, Vault

OWNERS = tuple(f"dc000000-0000-4000-8000-00000000000{i}" for i in range(1, 5))
BOX = Vault(os.urandom(32), os.urandom(32))
NOW = datetime.now(UTC)
KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
PLAY = PlaySetup(PlaySandbox("premium", "month", "year"), "test@fixture.iam.gserviceaccount.com", KEY)
PRODUCT = "fixture.rollover"
REPLACEMENT = "fixture.replacement"


class LocalLedger(StoreLedger):
    def _connect(self) -> Database:
        socket = os.getenv("PGHOST", "/var/run/postgresql")
        if not (Path(socket).is_absolute() or socket == "127.0.0.1"):
            raise ValueError("Use a disposable local PostgreSQL cluster")
        if self.url not in {"vayad_snapshot_rehearsal", "vayad_cx13_clean", "vayad_store_rehearsal"}:
            raise ValueError("Unexpected fixture database")
        return psycopg.connect(host=socket, user="vayad_store_login", dbname=self.url,
                                autocommit=True, connect_timeout=4, prepare_threshold=None)


def prove_isolation(ledger: LocalLedger) -> None:
    for owner in OWNERS:
        assert ledger.register(owner, "play", BOX.account("play", owner))
    barrier = Barrier(2, timeout=10)

    def race(person: str) -> str:
        observation = Observation(BOX.account("play", person), "annual", "ACTIVE", NOW-timedelta(days=1),
                                  NOW+timedelta(days=120), True)
        iteration = ledger.attempt()
        barrier.wait()
        return ledger.apply("play", BOX.fingerprint("play", "fixture.shared"),
                            BOX.seal("play", "fixture.shared"), observation, None, iteration, None)

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(race, OWNERS[:2])) == ["conflict", "ok"]
    with ledger.transaction() as db:
        assert db.execute("select current_user,session_user").fetchone() == (
            "vayad_store_runner", "vayad_store_login")
        assert db.execute("select has_table_privilege(current_user,"
                          "'vayad_private.store_receipts','select,insert,update,delete')").fetchone() == (False,)


def prove_delivery(ledger: LocalLedger) -> None:
    account = BOX.account("play", OWNERS[2])
    channel = Channel("play", PLAY, ledger, BOX)
    pending = True
    outage = True
    replacement = False
    acknowledgments: list[str] = []

    def respond(method: str, url: str, *args: object, **kwargs: object) -> tuple[int, dict[str, str], bytes]:
        nonlocal pending
        if url == "https://oauth2.googleapis.com/token":
            return 200, {}, b'{"access_token":"fixture","token_type":"Bearer"}'
        if method == "POST":
            assert url.endswith("/tokens/" + PRODUCT + ":acknowledge")
            acknowledgments.append(method)
            if outage:
                return 503, {}, b""
            pending = False
            return 204, {}, b""
        assert method == "GET"
        order = {
            "kind": "androidpublisher#subscriptionPurchaseV2",
            "subscriptionState": "SUBSCRIPTION_STATE_ACTIVE",
            "startTime": (NOW-timedelta(minutes=10)).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "externalAccountIdentifiers": {"obfuscatedExternalAccountId": account},
            "acknowledgementState": "ACKNOWLEDGEMENT_STATE_" + ("PENDING" if pending else "ACKNOWLEDGED"),
            "lineItems": [{"productId": "premium", "offerDetails": {"basePlanId": "year" if replacement else "month"},
                           "latestSuccessfulOrderId": "fixture", "autoRenewingPlan": {"autoRenewEnabled": True},
                           "expiryTime": (NOW+timedelta(days=9)).strftime("%Y-%m-%dT%H:%M:%SZ")}],
        }
        if replacement:
            order["linkedPurchaseToken"] = PRODUCT
        return 200, {}, json.dumps(order).encode()

    with patch.dict(os.environ, {"VERCEL": "1", "VERCEL_ENV": "production", "VERCEL_TARGET_ENV": "production",
                                "VAYAD_PLAY_LIVE_VERIFICATION": "1", "VAYAD_PLAY_LIVE_CHECKOUT": "0"}), \
            patch("services.api.provider_http._exchange", side_effect=respond):
        try:
            channel.refresh(PRODUCT, expected=account)
        except ProviderTransportError:
            pass
        else:
            raise AssertionError("Acknowledgment outage was not reported")
        assert pending and acknowledgments == ["POST"]
        outage = False
        recovered = channel.refresh(PRODUCT, expected=account)
        assert recovered and recovered.active and not recovered.ack and len(acknowledgments) == 2
        replacement = True
        updated = channel.refresh(REPLACEMENT, message="76543")
        assert updated and updated.plan == "annual"
        assert channel.refresh(REPLACEMENT, message="76543") is None
        replacement = False
        assert channel.refresh(PRODUCT, message="76544") is None

    # Exercise two competing refreshes of the same purchase, including a late response.
    early, late = ledger.attempt(), ledger.attempt()
    assert early < late
    old = BOX.account("play", OWNERS[3])
    until = NOW+timedelta(days=10)
    ref = BOX.fingerprint("play", "fixture.other")
    sealed = BOX.seal("play", "fixture.other")
    for state, active, seq, outcome in (("ON_HOLD", False, late, "ok"), ("ACTIVE", True, early, "stale")):
        observation = Observation(old, "monthly", state, NOW, until, active)
        assert ledger.apply("play", ref, sealed, observation, None, seq, None) == outcome
    assert base64.b64encode(ref) not in sealed


if __name__ == "__main__":
    worker = LocalLedger(sys.argv[1])
    prove_isolation(worker)
    prove_delivery(worker)
    print("Scoped store login, concurrent binding, outage recovery, upgrades, replay and stale refresh passed.")
