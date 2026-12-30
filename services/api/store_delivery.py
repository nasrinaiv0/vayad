"""Project fresh, server-verified Apple and Play subscription status into account access."""
import base64
import hmac
import os
import re
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import UTC, datetime
from time import monotonic
from typing import Literal

import jwt
import psycopg
from fastapi import APIRouter, HTTPException, Request
from starlette.concurrency import run_in_threadpool

from . import store_lifecycle as lifecycle
from .auth import UUID, VerifiedPrincipal
from .database import DATABASE_CA, set_worker_role, validate_database_url, verify_worker_login
from .provider_http import ProviderHttpTransport, store_live_enabled
from .recurring_runtime import require_scheduler
from .store_billing import VerificationError, store_object
from .store_config import AppleSetup, PlaySetup, Store, credentials
from .store_lifecycle import Observation, Vault

router = APIRouter(prefix="/api/v1/store", include_in_schema=False)
APPLE_PUSH = "/api/v1/store/notifications/apple"
UNAVAILABLE = "Unable to confirm subscription"
ERRORS = (psycopg.Error, OSError, ValueError, TypeError, KeyError, OverflowError,
          RecursionError, jwt.PyJWTError)
ROLE: Literal["vayad_store_runner"] = "vayad_store_runner"
Database = psycopg.Connection[tuple[object, ...]]


@dataclass(frozen=True, slots=True, repr=False)
class StoreLedger:
    url: str

    def _connect(self) -> Database:
        return psycopg.connect(self.url, sslmode="verify-full", sslrootcert=DATABASE_CA,
                                gssencmode="disable", autocommit=True, connect_timeout=5,
                                prepare_threshold=None, application_name="vayad-store")

    @contextmanager
    def transaction(self) -> Iterator[Database]:
        with self._connect() as db, db.transaction():
            db.execute("set local statement_timeout = '5s'")
            db.execute("set local lock_timeout = '2s'")
            verify_worker_login(db, ROLE)
            set_worker_role(db, ROLE)
            yield db

    def register(self, owner: str, store: Store, account: str) -> bool:
        with self.transaction() as db:
            return db.execute("select vayad_private.store_register(%s,%s,%s)",
                              (owner, store, account)).fetchone() == (True,)

    def attempt(self) -> int:
        with self.transaction() as db:
            row = db.execute("select vayad_private.store_attempt()").fetchone()
            if not row or type(row[0]) is not int:
                raise VerificationError(UNAVAILABLE)
            return row[0]

    def apply(self, store: Store, fingerprint: bytes, sealed: bytes, result: Observation,
              previous: bytes | None, revision: int, notice: bytes | None) -> str:
        with self.transaction() as db:
            row = db.execute(
                "select vayad_private.store_apply(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)",
                (store, result.account, fingerprint, sealed, result.plan, result.state,
                 result.start, result.end, result.active, result.ack, previous, revision, notice),
            ).fetchone()
            if not row or not isinstance(row[0], str):
                raise VerificationError(UNAVAILABLE)
            return row[0]

    def due(self, store: Store) -> tuple[bytes, bytes] | None:
        with self.transaction() as db:
            row = db.execute("select * from vayad_private.store_recheck(%s)", (store,)).fetchone()
            if row is None:
                return None
            if not isinstance(row[0], bytes) or not isinstance(row[1], bytes):
                raise VerificationError(UNAVAILABLE)
            return row[0], row[1]


@dataclass(frozen=True, slots=True, repr=False)
class Channel:
    store: Store
    catalog: AppleSetup | PlaySetup
    ledger: StoreLedger
    vault: Vault
    app_id: int = 0
    push_email: str = ""
    subscription: str = ""

    def account(self, principal: VerifiedPrincipal) -> str:
        tag = self.vault.account(self.store, principal.subject)
        if not self.ledger.register(principal.subject, self.store, tag):
            raise VerificationError(UNAVAILABLE)
        return tag

    def purchasable(self, principal: VerifiedPrincipal) -> bool:
        return not principal.premium and os.getenv(f"VAYAD_{self.store.upper()}_LIVE_CHECKOUT") == "1"

    def refresh(self, raw: str, *, expected: str | None = None, transaction: str | None = None,
                message: str | None = None) -> Observation | None:
        """Use the same status reader for purchase, restore, signed notices and periodic repair."""
        ref = self.vault.fingerprint(self.store, raw)
        event = self.vault.delivery(self.store, message) if message else None
        http = ProviderHttpTransport()
        catalog = self.catalog
        now = datetime.now(UTC)
        bearer = catalog.bearer(now) if isinstance(catalog, AppleSetup) else catalog.bearer(now, http)
        for attempt in range(2):
            revision = self.ledger.attempt()
            if isinstance(catalog, AppleSetup):
                payload = http.apple_live_subscription(raw, access_token=bearer)
                result = lifecycle.apple_status(catalog.catalog, self.app_id, raw, transaction,
                                                store_object(payload), datetime.now(UTC))
            else:
                payload = http.play_live_purchase(raw, access_token=bearer)
                result = lifecycle.play_status(catalog.catalog, raw, store_object(payload), datetime.now(UTC))
            if expected is not None and not hmac.compare_digest(result.account, expected):
                raise VerificationError(UNAVAILABLE)
            previous = self.vault.fingerprint(self.store, result.linked) if result.linked else None
            outcome = self.ledger.apply(self.store, ref, self.vault.seal(self.store, raw), result,
                                        previous, revision, event)
            if message and outcome in {"duplicate", "retired", "unknown", "stale"}:
                # Repeats, superseded tokens and erased accounts have no work to grant.
                return None
            if outcome != "ok":
                raise VerificationError(UNAVAILABLE)
            if not result.ack:
                return result
            if attempt or not isinstance(catalog, PlaySetup):
                break
            # Acknowledge only after committing the bound grant and a durable retry.
            # An interrupted response leaves the purchase due for another server read.
            http.acknowledge_play_live(raw, product=catalog.catalog.product, access_token=bearer)
            expected, event = result.account, None
        raise VerificationError(UNAVAILABLE)


def configuration(store: Store, owner: VerifiedPrincipal | None = None) -> Channel | None:
    if not store_live_enabled(store):
        return None
    if owner is not None:
        users = os.getenv(f"VAYAD_{store.upper()}_TEST_USERS", "").strip()
        reserved = [user.strip() for user in users.split(",")] if users else []
        if (owner.suspended or owner.subject in reserved or len(reserved) > 100
                or not all(UUID.fullmatch(user) for user in reserved)):
            return None
    try:
        url = os.environ["VAYAD_STORE_DATABASE_URL"]
        validate_database_url(url, expected_user="vayad_store_login")
        vault = Vault(base64.b64decode(os.environ["VAYAD_STORE_BINDING_KEY"], validate=True),
                      base64.b64decode(os.environ["VAYAD_STORE_ENCRYPTION_KEY"], validate=True))
        if os.getenv("VAYAD_STORE_TEST_KEY") and base64.b64decode(
                os.environ["VAYAD_STORE_TEST_KEY"], validate=True) in {vault.binding, vault.cipher}:
            return None
        catalog = credentials(store)
        if isinstance(catalog, AppleSetup):
            app = os.environ["VAYAD_STORE_APPLE_APP_ID"]
            if re.fullmatch(r"[1-9][0-9]{0,17}", app):
                return Channel("apple", catalog, StoreLedger(url), vault, app_id=int(app))
        if isinstance(catalog, PlaySetup):
            email = os.environ["VAYAD_STORE_PLAY_PUSH_EMAIL"]
            subscription = os.environ["VAYAD_STORE_PLAY_SUBSCRIPTION"]
            if (re.fullmatch(r"[a-z0-9-]+@[a-z0-9-]+\.iam\.gserviceaccount\.com", email)
                    and email != catalog.email and re.fullmatch(
                        r"projects/[a-z0-9-]+/subscriptions/[a-zA-Z][a-zA-Z0-9._~+%-]{2,254}",
                        subscription)):
                return Channel("play", catalog, StoreLedger(url), vault,
                               push_email=email, subscription=subscription)
    except (KeyError, ValueError, TypeError):
        return None
    return None


def verify_and_refresh(channel: Channel, content: bytes, authorization: str) -> None:
    try:
        obj = store_object(content)
        if isinstance(channel.catalog, AppleSetup):
            if set(obj) != {"signedPayload"} or not isinstance(obj["signedPayload"], str):
                raise VerificationError(UNAVAILABLE)
            pointer = lifecycle.apple_notice(channel.catalog.catalog, channel.app_id,
                                              obj["signedPayload"], datetime.now(UTC))
        else:
            if obj.get("subscription") != channel.subscription:
                raise VerificationError(UNAVAILABLE)
            keys = ProviderHttpTransport().play_signing_keys()
            pointer = lifecycle.play_notice(obj, authorization, keys, channel.push_email,
                                              channel.subscription)
    except (TypeError, ValueError, RecursionError):
        raise HTTPException(400, "Invalid store notification") from None
    if pointer is not None:
        channel.refresh(pointer[0], message=pointer[1])


@router.post("/notifications/{store}")
async def notify(store: Store, request: Request) -> dict[str, bool]:
    authorization = ""
    if store == "play":
        headers = request.headers.getlist("authorization")
        if (len(headers) != 1 or len(headers[0]) > 8192 or not re.fullmatch(
                r"Bearer [A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+){2}", headers[0])):
            raise HTTPException(401, "Signed notification required")
        authorization = headers[0]
    channel = configuration(store)
    if channel is None:
        raise HTTPException(503, UNAVAILABLE)
    try:
        await run_in_threadpool(verify_and_refresh, channel, await request.body(), authorization)
        return {"received": True}
    except ERRORS:
        raise HTTPException(503, UNAVAILABLE) from None


@router.get("/internal/reconcile")
def reconcile(request: Request) -> dict[str, int]:
    require_scheduler(request, UNAVAILABLE)
    channels: list[Channel] = []
    enabled: tuple[Store, Store] = ("apple", "play")
    for store in enabled:
        if store_live_enabled(store):
            channel = configuration(store)
            if channel is None:
                raise HTTPException(503, UNAVAILABLE)
            channels.append(channel)
    # Alternate providers and limit work within Vercel's request budget.
    deadline = monotonic() + 27
    processed = 0
    failed = False
    while channels and processed < 12 and monotonic() < deadline:
        next_channel = channels.pop(0)
        try:
            due = next_channel.ledger.due(next_channel.store)
            if due is None:
                continue
            token = next_channel.vault.open(next_channel.store, *due)
            next_channel.refresh(token)
            processed += 1
            channels.append(next_channel)
        except ERRORS:
            failed = True
    if failed:
        raise HTTPException(503, UNAVAILABLE)
    return {"processed": processed}
