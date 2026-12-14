"""Durable settlement for verified sandbox events, with no public ingress route."""
import os
from datetime import datetime

from psycopg import Connection, DatabaseError

from .database import is_idle_autocommit
from .maya import MayaSandbox
from .payments import MAX_LEDGER_MINOR, Outcome, ProviderEvent, SignatureError
from .paymongo import PayMongoSandbox


def require_sandbox(db: Connection[tuple[object, ...]]) -> None:
    if (os.getenv("VAYAD_GROUP_SETTLEMENT_SANDBOX") != "1"
            or os.getenv("VERCEL_ENV") not in ("development", "preview")):
        raise PermissionError("Sandbox settlement is unavailable")
    if not is_idle_autocommit(db):
        raise ValueError("Sandbox settlement requires an idle autocommit connection")


def reconcile_paymongo(
    db: Connection[tuple[object, ...]], provider: PayMongoSandbox,
    headers: dict[str, str], body: bytes, now: datetime,
) -> Outcome:
    require_sandbox(db)
    return _commit_verified_payment(db, provider.verify(headers, body, now))


def reconcile_maya(
    db: Connection[tuple[object, ...]], provider: MayaSandbox, body: bytes,
) -> Outcome:
    require_sandbox(db)
    return _commit_verified_payment(db, provider.confirm(body))


def _commit_verified_payment(db: Connection[tuple[object, ...]], event: ProviderEvent) -> Outcome:
    if (event.provider not in ("paymongo-sandbox", "maya-sandbox") or event.type != "payment.paid"
            or not 0 < event.amount_minor <= MAX_LEDGER_MINOR
            or event.checkout_id is None or event.checkout_reference is None):
        raise SignatureError("Unsupported sandbox settlement evidence")
    with db.transaction():
        db.execute("set local role vayad_group_sandbox_settlement")
        db.execute("set local statement_timeout = '5s'")
        db.execute("set local lock_timeout = '3s'")
        row = db.execute(
            "select vayad_private.apply_group_sandbox_payment(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)",
            (event.provider, event.event_id, event.payment_id, event.merchant_id,
             event.portal_reference, event.amount_minor, event.currency, event.checkout_id, event.checkout_reference,
             event.occurred_at),
        ).fetchone()
        if row is None:
            raise DatabaseError("Sandbox settlement result is unavailable")
        match row[0]:
            case "applied" | "duplicate" | "rejected" | "review" | "recorded" as outcome:
                return outcome
            case _:
                raise DatabaseError("Sandbox settlement result is invalid")
