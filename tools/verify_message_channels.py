"""Connect a Telegram bot, ask a client, send reminders by themselves, stop and disconnect, through the real API and a disposable database.

Telegram is a stand-in in this process. No network request is made.
Usage: python -m tools.verify_message_channels [draft login] [scheduled job login] [administrator of this disposable database]
"""
import base64
import json
import os
import sys
from datetime import date
from typing import Any
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

import psycopg
from fastapi.testclient import TestClient

from services.api import main, message_runner
from services.api.auth import VerifiedPrincipal, checked_identity
from services.api.channels import wire
from services.api.channels.telegram import SECRET_HEADER

DRAFTS = sys.argv[1] if len(sys.argv) > 1 else "dbname=vayad_snapshot_rehearsal"
JOB = sys.argv[2] if len(sys.argv) > 2 else DRAFTS
ADMIN = sys.argv[3] if len(sys.argv) > 3 else DRAFTS
OWNER, SESSION = "da000000-0000-4000-8000-000000000001", "da000000-0000-4000-8000-000000000002"
CLIENT, INVOICE, PLAN = (f"da000000-0000-4000-8000-{n:012}" for n in (3, 4, 5))
PERSON = VerifiedPrincipal(subject=OWNER, workspace=f"personal:{OWNER}", premium=True, role="owner", session_id=SESSION, assurance="aal1", email="messages@example.test")
SECRET = "cron" * 10
connect = psycopg.connect


class Telegram:
    """Answers like the Bot API and keeps what it was asked to send."""

    def __init__(self) -> None:
        self.hook: dict[str, Any] = {}
        self.sent: list[dict[str, Any]] = []
        self.silent = False

    def __call__(self, call: wire.Call) -> wire.Reply:
        method, body = call.url.rsplit("/", 1)[1], json.loads(call.body or b"{}")
        result: Any = True
        if method == "getMe":
            result = {"first_name": "Example reminders", "username": "example_bot"}
        elif method == "getWebhookInfo":
            result = {"url": self.hook.get("url", "")}
        elif method == "setWebhook":
            self.hook = body
        elif method == "deleteWebhook":
            self.hook = {}
        elif method == "sendMessage":
            self.sent.append(body)
            if self.silent:
                raise wire.NoAnswer(sent=True)
            result = {"message_id": len(self.sent)}
        return wire.Reply(200, json.dumps({"ok": True, "result": result}).encode())


def prepare() -> tuple[str, date]:
    """One account with one client and one open invoice, and a place where it is noon now."""
    with connect(ADMIN) as db:
        db.execute("insert into auth.users(id, email, created_at) values (%s, 'messages@example.test', now())", (OWNER,))
        db.execute("insert into auth.sessions(id, user_id, aal) values (%s, %s, 'aal1')", (SESSION, OWNER))
        db.execute("insert into vayad_private.subscription_entitlements(owner_id, plan, starts_at, valid_until) values (%s, 'monthly', now() - interval '1 day', now() + interval '1 day')", (OWNER,))
        db.execute("""insert into public.business_profiles(owner_id, profile) values (%s, '{"name": "NasrinAI Software Development", "use": "business"}')""", (OWNER,))
        db.execute("insert into public.workspace_clients(id, owner_id, name, email) values (%s, %s, 'Dirk', '')", (CLIENT, OWNER))
        db.execute("select vayad_private.persist_complete_draft(%s, %s, 'aal1', %s, %s::jsonb)", (OWNER, SESSION, INVOICE, json.dumps({
            "version": 1, "totals": {"total": "1200"}, "content": {
                "client_name": "Dirk", "draft_number": "INV-0103", "payment_terms_days": 30, "customer": {"email": ""},
                "invoice": {"currency": "PHP", "issue_date": "2026-12-01", "due_date": "2026-12-31", "items": [{"quantity": "1", "unit_price": "1200"}]}}})))
        row = db.execute("""select z.name, (now() at time zone z.name)::date from pg_catalog.pg_timezone_names z
                            where z.name ~ '^Etc/GMT[+-][0-9]+$' and extract(hour from now() at time zone z.name) = 12 order by z.name limit 1""").fetchone()
    assert row is not None
    return row[0], row[1]


def a_week_passes() -> None:
    """Time is moved by editing this disposable database. The days are part of what was approved, so that moves along."""
    with connect(ADMIN) as db:
        # In two steps, because two reminders of a plan never share a day, not even while they are moved one by one.
        for days in (-1007, 1000):
            db.execute("update vayad_private.message_steps set send_on = send_on + %s where plan_id = %s", (days, PLAN))
        db.execute("update vayad_private.message_sends set claimed_at = claimed_at - interval '7 days', settled_at = settled_at - interval '7 days' where plan_id = %s", (PLAN,))
        db.execute("update vayad_private.message_approvals set digest = vayad_private.message_fingerprint(plan_id, wording) where plan_id = %s", (PLAN,))


def check() -> None:
    telegram, (zone, today) = Telegram(), prepare()
    http = TestClient(main.app, base_url="https://localhost")

    def call(path: str, body: object = None, expected: int = 200, **headers: str) -> Any:
        answer = http.get(f"/api/v1/{path}", headers=headers) if body is None else http.post(f"/api/v1/{path}", json=body, headers=headers)
        assert answer.status_code == expected, (path, answer.status_code, answer.text)
        return answer.json()

    def run() -> Any:
        return call("automation/internal/messages", authorization=f"Bearer {SECRET}")

    def says(number: int, text: str, chat: int = 42) -> Any:
        account = urlsplit(telegram.hook["url"]).path.removeprefix("/api/v1/")
        return call(account, {"update_id": number, "message": {"chat": {"id": chat, "type": "private"}, "text": text}}, **{SECRET_HEADER: telegram.hook["secret_token"]})

    def plan() -> Any:
        [found] = call(f"personal/messages?today={today}")
        return found

    def approve(positions: list[int]) -> None:
        shown = call(f"message-apps/plans/{PLAN}")
        call(f"message-apps/plans/{PLAN}", {"seen": shown["seen"], "positions": positions})

    with patch.object(wire, "https", telegram):
        assert call("capabilities")["message_apps"] == [] or main.app.state.jwt_config is not None
        assert call("message-apps", {"provider": "telegram", "fields": {"token": "123456789:" + "x" * 35}})["ways"][0]["account"]["state"] == "ready"
        call("personal/messages?today=" + str(today), {"id": PLAN, "estimate_id": INVOICE, "time_zone": zone, "steps": [
            {"send_on": str(date.fromordinal(today.toordinal() + days)), "channel": "telegram", "words": f"Reminder {n}"} for n, days in enumerate((0, 7, 14, 21), 1)]})
        assert plan()["ready"] == 1 and call(f"message-apps/plans/{PLAN}")["messages"][0]["why"] == "ask"

        [asked] = [way for way in call(f"message-apps/clients/{CLIENT}/telegram", {})["ways"] if way["state"] == "asked"]
        token = urlsplit(asked["link"]).fragment.removeprefix("reminders/")
        page = call("reminders/lookup", {"token": token})
        assert (page["business"], page["state"], page["open"]) == ("NasrinAI Software Development", "asked", True)
        answer = call("reminders/agree", {"token": token, "time_zone": zone})
        [code] = parse_qs(urlsplit(answer["link"]).query)["start"]
        assert answer["state"] == "waiting" and says(1, f"/start {code}")["text"].startswith("You’ll get your reminders from NasrinAI")
        assert call("reminders/lookup", {"token": token})["state"] == "agreed" and says(1, f"/start {code}") == {}

        assert run() == {"handled": 0, "sent": 0}, "A reminder went out before the person turned it on"
        shown = call(f"message-apps/plans/{PLAN}")
        call(f"message-apps/plans/{PLAN}", {"seen": "0" * 64, "positions": [1]}, 409)
        assert call(f"message-apps/plans/{PLAN}", {"seen": shown["seen"], "positions": [1, 2, 3, 4]})["state"] == "on"
        assert plan()["ready"] is None and plan()["steps"][0]["automatic"]

        assert run() == {"handled": 1, "sent": 1} and run() == {"handled": 0, "sent": 0}
        [sent] = telegram.sent
        assert sent["chat_id"] == 42 and sent["text"] == shown["messages"][0]["text"], "The client got another text than the person approved"
        assert (plan()["steps"][0]["status"], plan()["steps"][0]["result"]) == ("sent", "accepted")

        a_week_passes()
        telegram.silent = True
        assert run() == {"handled": 1, "sent": 0} and run() == {"handled": 0, "sent": 0} and len(telegram.sent) == 2, "An unclear message was sent again"
        assert plan()["steps"][1]["result"] == "unknown" and plan()["ready"] is None
        telegram.silent = False

        a_week_passes()
        assert says(2, "STOP")["text"].startswith("Done.") and run() == {"handled": 0, "sent": 0} and len(telegram.sent) == 2
        way = call(f"message-apps/clients/{CLIENT}")["ways"][0]
        assert (way["state"], way["link"]) == ("stopped", None) and plan()["state"] == "opted_out"
        call(f"message-apps/clients/{CLIENT}/telegram", {}, 409)

        [code] = parse_qs(urlsplit(call("reminders/agree", {"token": token, "time_zone": zone})["link"]).query)["start"]
        assert says(3, f"/start {code}", chat=43)["text"].startswith("You stopped these reminders from another chat"), "Another chat took back their stop"
        assert says(4, "START")["text"].startswith("You’ll get") and run() == {"handled": 0, "sent": 0}, "An approval from before the stop still counted"
        approve([3, 4])
        assert run() == {"handled": 1, "sent": 1}, "Their own new yes did not count"
        a_week_passes()
        assert call("reminders/stop", {"token": token})["state"] == "stopped" and run() == {"handled": 0, "sent": 0}

        assert call("message-apps/telegram/disconnect", {})["ways"][0]["account"] is None and telegram.hook == {}
        with connect(ADMIN) as db:
            assert db.execute("select count(*) from vayad_private.message_accounts where owner_id = %s", (OWNER,)).fetchone() == (0,)
        assert call(f"message-apps/plans/{PLAN}/stop", {})["state"] == "off"
    print("Message account, client agreement, automatic reminders, unclear result, stop and disconnect checks passed.")


def route(url: str, **_: object) -> psycopg.Connection[Any]:
    return connect(JOB if "vayad_message_login" in url else DRAFTS, prepare_threshold=None)


if __name__ == "__main__":
    key = base64.urlsafe_b64encode(os.urandom(32)).decode()
    main.app.dependency_overrides[checked_identity] = lambda: PERSON
    with (patch.object(psycopg, "connect", route), patch.object(message_runner, "THREADS", 2), patch.dict(os.environ, {
            "VAYAD_COMPLETE_DRAFTS_ENABLED": "1", "VAYAD_DRAFT_DATABASE_URL": "postgresql://vayad_draft_login@db.fixture.example/fixtures",
            "VAYAD_MESSAGES_DATABASE_URL": "postgresql://vayad_message_login@db.fixture.example/fixtures", "VAYAD_PUBLIC_ORIGIN": "https://vayad.example",
            "VAYAD_MAIL_STATE_KEY": key, "VAYAD_MAIL_CREDENTIAL_KEYS": f"1:{key}", "VAYAD_MAIL_CREDENTIAL_ACTIVE_KEY": "1",
            "VAYAD_MESSAGES_ENABLED": "1", "VAYAD_TELEGRAM_ENABLED": "1", "CRON_SECRET": SECRET})):
        check()
