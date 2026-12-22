"""Fictional acceptance fixtures. No real people, accounts, providers or money."""
from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import UTC, date, datetime
from zoneinfo import ZoneInfo

from services.api.automation import RuleDefinition, example_rule
from services.api.engine import Engine
from services.api.mail import FakeEmailProvider
from services.api.payments import HmacSignedProvider, create_portal_link, token_hash
from services.api.store import Client, EmailConnection, Invoice, Membership, Store, Workspace

MANILA = ZoneInfo("Asia/Manila")
OWNER = "user_owner_fixture"
SECRET = b"fixture-webhook-secret-0123456789abcdef"
MERCHANTS = {"ws_horizon": "merchant_fixture_1"}


def manila(y: int, m: int, d: int, hh: int = 0, mm: int = 0) -> datetime:
    return datetime(y, m, d, hh, mm, tzinfo=MANILA)


@dataclass
class World:
    store: Store
    engine: Engine
    mail: FakeEmailProvider
    payments: HmacSignedProvider
    token: str
    version: str
    assignment: str


def build(rule: RuleDefinition | None = None, *, total_minor: int = 2_500_000,
          approve_at: datetime | None = None) -> World:
    store = Store()
    with store.transaction() as s:
        s.workspaces["ws_horizon"] = Workspace("ws_horizon", "Horizon Studio (fictional)",
                                               "Asia/Manila", owner_email="billing@horizon.example",
                                               owner_phone="+63 2 8000 0000")
        s.workspaces["ws_other"] = Workspace("ws_other", "Other Co (fictional)", "UTC")
        s.memberships += [Membership("ws_horizon", OWNER, "owner"),
                          Membership("ws_other", "user_other", "owner")]
        s.clients["cl_atlas"] = Client("cl_atlas", "ws_horizon", "Atlas Hotel (fictional)",
                                       "ap@atlas.example")
        s.invoices["inv_48"] = Invoice("inv_48", "ws_horizon", "cl_atlas", "INV-0048", "PHP",
                                       total_minor, date(2027, 1, 6), date(2027, 1, 20))
        s.connections["conn_1"] = EmailConnection("conn_1", "ws_horizon", "fake",
                                                  "billing@horizon.example", scopes=("send",),
                                                  token_ref="vault://fixture/conn_1")
    mail = FakeEmailProvider()
    engine = Engine(store, {"fake": mail}, portal_base="https://pay.vayad.example")
    approved = approve_at or manila(2027, 1, 10, 10)
    token = create_portal_link(store, workspace_id="ws_horizon", invoice_id="inv_48",
                               now=approved, actor=OWNER)
    engine.portal_tokens["inv_48"] = token
    version = engine.approve("ws_horizon", rule or example_rule(), actor=OWNER, now=approved)
    assignment = engine.assign("ws_horizon", "inv_48", version, "conn_1", actor=OWNER,
                               now=approved)
    return World(store, engine, mail, HmacSignedProvider("sandbox", [SECRET]), token, version,
                 assignment)


def event_body(w: World, event_id: str, kind: str, amount: int, *, payment_id: str = "pay_1",
               currency: str = "PHP", at: datetime, merchant: str = "merchant_fixture_1",
               **extra: str) -> bytes:
    return json.dumps({**extra, "id": event_id, "type": kind, "payment_id": payment_id,
                       "reference": token_hash(w.token), "amount_minor": amount,
                       "currency": currency, "occurred_at": at.astimezone(UTC).isoformat(),
                       "merchant_id": merchant}).encode()
