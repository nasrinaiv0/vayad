"""Connect a mailbox, email a draft from it, follow it up and disconnect, through the real API and a disposable database.

The mail server and Google's token endpoint are stand-ins in this process. No network request is made.
Usage: python -m tools.verify_personal_mailboxes [mailbox login] [scheduled job login] [administrator of this disposable database]
"""
import base64
import json
import os
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, date, datetime, timedelta
from typing import Any
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit
from uuid import UUID

import psycopg
from fastapi.testclient import TestClient

from services.api import follow_up_runner, follow_ups, mailbox_send, mailbox_store, mailboxes, main
from services.api.auth import VerifiedPrincipal, checked_identity
from services.api.client_mail import Reading
from services.api.client_reply import ClientEmail
from services.api.designs import BUILT_IN
from services.api.draft_snapshots import DraftContent, create_snapshot
from services.api.google_revocation import GOOGLE_REVOKE_URL
from services.api.mail import GMAIL_SCOPES
from services.api.mailbox_vault import PasswordAccess
from services.api.tests.test_design_pdf import body as invoice

DATABASE = sys.argv[1] if len(sys.argv) > 1 else "dbname=vayad_snapshot_rehearsal"
RUNNER = sys.argv[2] if len(sys.argv) > 2 else DATABASE
ADMIN = sys.argv[3] if len(sys.argv) > 3 else DATABASE
OWNER = "d1000000-0000-4000-8000-000000000001"
PERSON = VerifiedPrincipal(subject=OWNER, workspace=f"personal:{OWNER}", premium=True, role="owner",
                           session_id="d2000000-0000-4000-8000-000000000001", assurance="aal1", email="mailbox@example.test")
connect = psycopg.connect


class Google:
    renewals = 0
    withdrawn = 0

    def post(self, url: str, *, headers: dict[str, str], body: bytes) -> tuple[int, dict[str, str], bytes]:
        form = parse_qs(body.decode())
        if url == GOOGLE_REVOKE_URL:
            Google.withdrawn += form["token"] == ["refresh"]
            return 200, {}, b"{}"
        answer: dict[str, Any] = {"access_token": "first", "expires_in": 1, "token_type": "Bearer", "scope": " ".join(GMAIL_SCOPES)}
        if form["grant_type"] == ["refresh_token"]:
            Google.renewals += 1
            answer |= {"access_token": "renewed", "expires_in": 3600}
        else:
            claims = {"iss": "https://accounts.google.com", "aud": "sandbox-client", "email": "Studio@Example.test", "email_verified": True,
                      "exp": int((datetime.now(UTC) + timedelta(hours=1)).timestamp())}
            answer |= {"refresh_token": "refresh", "id_token": "h." + base64.urlsafe_b64encode(json.dumps(claims).encode()).decode().rstrip("=") + ".s"}
        return 200, {}, json.dumps(answer).encode()


def follow_up(call: Any) -> None:
    """Start, steer, run and answer a follow-up. Time is moved by editing this disposable database."""
    due = date.today() + timedelta(days=20)
    draft: dict[str, Any] = invoice(BUILT_IN["emerald"])
    draft["invoice"] |= {"issue_date": str(due - timedelta(days=30)), "due_date": str(due)}
    # The runner checks the balance of a saved invoice for this exact recipient.
    # Persist the same validated content before scheduling, as the workspace does.
    draft["customer"]["email"] = "client@example.test"
    saved = create_snapshot(DraftContent.model_validate(draft))
    invoice_id = "d3000000-0000-4000-8000-000000000003"
    with connect(ADMIN) as db:
        db.execute("select vayad_private.persist_complete_draft(%s,%s,%s,%s,%s::jsonb)",
                   (OWNER, PERSON.session_id, PERSON.assurance, invoice_id, saved.model_dump_json()))
    delivered: list[bytes] = []
    answer: list[ClientEmail] = []
    secret = "cron" * 10

    def smtp(access: PasswordAccess, sender: str, to: str, message: bytes) -> str:
        delivered.append(message)
        return "accepted"

    def make_due() -> None:
        with connect(ADMIN) as db:
            noon = db.execute("select name from pg_timezone_names where extract(hour from clock_timestamp() at time zone name) = 12 "
                              "and name like '%/%' and name not like 'posix/%' and name not like 'right/%' order by name limit 1").fetchone()
            assert noon is not None
            # A restored rehearsal may contain other people's synthetic schedules.
            assert db.execute("update vayad_private.follow_ups set time_zone = %s, retry_at = clock_timestamp() "
                              "where id = %s and owner_id = %s", (noon[0], made["id"], OWNER)).rowcount == 1
            db.execute("update vayad_private.follow_up_steps set settled_at = settled_at - interval '100 days', send_on = send_on - 100 "
                       "where follow_up_id = %s and settled_at is not null", (made["id"],))
            db.execute("""update vayad_private.follow_up_steps s set send_on = (clock_timestamp() at time zone f.time_zone)::date
                          from vayad_private.follow_ups f where f.id = %s and f.id = s.follow_up_id and s.status = 'waiting' and s.send_on =
                          (select min(x.send_on) from vayad_private.follow_up_steps x where x.follow_up_id = f.id and x.status = 'waiting')""",
                       (made["id"],))

    env = {"VAYAD_FOLLOW_UPS_ENABLED": "1", "CRON_SECRET": secret,
           "VAYAD_FOLLOW_UP_DATABASE_URL": "postgresql://vayad_follow_up_login@db.fixture.example/fixtures"}
    with (patch.dict(os.environ, env), patch.object(follow_up_runner, "THREADS", 2),
          patch.object(follow_up_runner, "read_client", lambda *_: Reading(list(answer))), patch.object(mailbox_send, "deliver", smtp),
          patch.object(follow_ups, "check_reading", lambda *_: None)):
        box = call("/api/v1/mailboxes/password", {"provider": "yahoo", "address": "studio@example.test", "password": "abcd"})
        email = {"draft": draft, "mailbox_id": box["id"], "to": "client@example.test", "send_id": "93000000-0000-4000-8000-000000000002"}
        days = follow_ups.reminder_days(due, datetime.now(UTC).date())
        plan = {"time_zone": "UTC", "reminders": [{"kind": kind, "on": str(day), "text": f"{kind} text"} for kind, day in days.items()],
                "weekly": "weekly text", "chosen": "chosen text"}
        root = "/api/v1/follow-ups"
        call(root, {"email": email, "plan": plan}, 409)
        call("/api/v1/draft/email", email)
        call(root, {"email": email, "plan": plan}, 409)
        assert call(f"{root}/mailboxes/{box['id']}", {"version": follow_ups.VERSION})["reads_version"] == follow_ups.VERSION
        made = call(root, {"email": email, "plan": plan})
        assert made["status"] == "active" and call(root, {"email": email, "plan": plan})["id"] == made["id"]

        def run() -> Any:
            response = TestClient(main.app, base_url="https://localhost").get(
                "/api/v1/automation/internal/follow-ups", headers={"Authorization": f"Bearer {secret}"})
            assert response.status_code == 200, response.text
            return response.json()

        assert run() == {"handled": 0, "sent": 0}
        make_due()

        payment = "d4000000-0000-4000-8000-000000000004"
        payment_key = (OWNER, PERSON.session_id, PERSON.assurance, payment)
        save = "select vayad_private.record_payment(%s,%s,%s,%s,%s,%s,%s)"
        remove = "select vayad_private.remove_payment(%s,%s,%s,%s)"

        def race_payment(*, removing: bool) -> None:
            # Keep the balance change open through the mailbox search. The recipient
            # lock also catches a runner that incorrectly skips the payment lock.
            with ThreadPoolExecutor(max_workers=1) as workers:
                with connect(ADMIN) as db:
                    if removing:
                        assert db.execute(remove, payment_key).fetchone() == (True,)
                    else:
                        assert db.execute(save, (*payment_key, invoice_id, saved.totals.total, date.today())).fetchone() == ("saved",)
                    db.execute("select pg_advisory_xact_lock(hashtextextended(%s, 670126))", (OWNER + email["to"],))
                    racing = workers.submit(run)
                    deadline = time.monotonic() + 5
                    while db.execute("""select exists (select from pg_stat_activity a
                                      where a.datname = current_database() and pg_backend_pid() = any(pg_blocking_pids(a.pid)))"""
                                     ).fetchone() != (True,):
                        assert not racing.done() and time.monotonic() < deadline, "The runner never reached the claim"
                        db.execute("select pg_stat_clear_snapshot()")
                        time.sleep(0.01)
                assert racing.result(timeout=10) == {"handled": 1, "sent": 0}, "A reminder went out with a stale balance"

        race_payment(removing=False)
        assert len(delivered) == 1 and call(root)["items"][0]["reason"] == "paid"
        with connect(ADMIN) as db:
            assert db.execute(remove, payment_key).fetchone() == (True,)
            assert db.execute(save, (*payment_key, invoice_id, "20.00", date.today())).fetchone() == ("saved",)
        call(f"{root}/{made['id']}/continue", {})
        race_payment(removing=True)
        assert len(delivered) == 1 and call(root)["items"][0]["problem"] == "check_failed"
        assert run() == {"handled": 0, "sent": 0}
        make_due()
        assert run() == {"handled": 1, "sent": 1} and run()["handled"] == 0 and len(delivered) == 2
        assert b"before text" in delivered[1]

        token = follow_ups.choice_token(mailbox_store.require_setup().state_key, UUID(made["id"]))
        page = call("/api/v1/pay-date/lookup", {"token": token})
        assert (page["label"], page["pay_on"], page["choices_left"]) == ("INV-22", None, 3)
        assert call("/api/v1/pay-date/choose", {"token": token, "date": page["earliest"]})["choices_left"] == 2
        call("/api/v1/pay-date/lookup", {"token": "a" * 43}, 404)
        make_due()
        assert run()["sent"] == 1 and b"chosen text" in delivered[2]

        answer.append(ClientEmail(subject="Re: EST-22", references="", text="Can I have an extension?", automatic=False))
        make_due()
        assert run() == {"handled": 1, "sent": 0} and call(root)["items"][0]["more_time_at"]
        answer[:] = [ClientEmail(subject="Re: EST-22", references="", text="I paid it today.", automatic=False)]
        make_due()
        assert run() == {"handled": 1, "sent": 0}
        assert call(root)["items"][0]["status"] == "paused" and call(root)["items"][0]["reason"] == "paid"
        answer.clear()
        call(f"{root}/{made['id']}/continue", {})
        call(f"{root}/pause-all", {"paused": True})
        make_due()
        assert run()["handled"] == 0
        call(f"{root}/pause-all", {"paused": False})
        assert run()["sent"] == 1 and b"weekly text" in delivered[3]
        assert call(f"{root}/{made['id']}/remove", {})["items"] == []
        call("/api/v1/pay-date/lookup", {"token": token}, 404)
        call(f"/api/v1/mailboxes/{box['id']}/disconnect", {})


def main_check() -> None:
    sent: list[str] = []

    def gmail(url: str, body: bytes, headers: dict[str, str]) -> int:
        sent.append(headers["Authorization"])
        return 200

    def smtp(access: PasswordAccess, sender: str, to: str, message: bytes) -> str:
        sent.append(access.password)
        return "unknown"

    key = base64.urlsafe_b64encode(os.urandom(32)).decode()
    with connect(DATABASE) as db:
        row = db.execute("select session_user::text").fetchone()
        assert row is not None
        login = row[0]
    env = {"VAYAD_MAILBOXES_ENABLED": "1", "VAYAD_PUBLIC_ORIGIN": "https://vayad.example", "VAYAD_MAIL_STATE_KEY": key,
           "VAYAD_MAIL_CREDENTIAL_KEYS": f"1:{key}", "VAYAD_MAIL_CREDENTIAL_ACTIVE_KEY": "1",
           "VAYAD_MAILBOX_DATABASE_URL": "postgresql://vayad_mailbox_login@db.fixture.example/fixtures",
           "VAYAD_GMAIL_CLIENT_ID": "sandbox-client", "VAYAD_GMAIL_CLIENT_SECRET": "sandbox-secret"}

    def route(url: str, **_: object) -> psycopg.Connection[Any]:
        return connect(RUNNER if "vayad_follow_up_login" in url else DATABASE, prepare_threshold=None)

    main.app.dependency_overrides[checked_identity] = lambda: PERSON
    http = TestClient(main.app, base_url="https://localhost")

    def call(path: str, body: object = None, expected: int = 200) -> Any:
        answer = http.get(path) if body is None else http.post(path, json=body)
        assert answer.status_code == expected, (path, answer.status_code, answer.text)
        return answer.json()

    def email(mailbox: str, expected: int = 200) -> Any:
        return call("/api/v1/draft/email", {"draft": invoice(BUILT_IN["emerald"]), "mailbox_id": mailbox, "to": "client@example.test",
                                            "send_id": "93000000-0000-4000-8000-000000000001"}, expected)

    with (patch.dict(os.environ, env), patch.object(mailbox_store, "LOGIN", login), patch.object(mailboxes, "check", lambda access: None),
          patch.object(psycopg, "connect", route),
          patch.object(mailboxes, "transport", Google()), patch.object(mailbox_send, "token_transport", Google()),
          patch.object(mailbox_send, "post", gmail), patch.object(mailbox_send, "deliver", smtp)):
        root = "/api/v1/mailboxes"
        assert call(root)["items"] == []
        state = parse_qs(urlsplit(call(f"{root}/gmail/authorize", {})["authorization_url"]).query)["state"][0]
        google = call(f"{root}/gmail/complete", {"code": "code", "state": state})
        call(f"{root}/gmail/complete", {"code": "code", "state": state}, 409)
        assert google["address"] == "studio@example.test"
        yahoo = call(f"{root}/password", {"provider": "yahoo", "address": "Second@Example.test", "password": "abcd efgh"})
        assert [box["id"] for box in call(root)["items"]] == [google["id"], yahoo["id"]]

        email(google["id"])
        email(google["id"])
        assert sent == ["Bearer renewed"] and Google.renewals == 1, "An accepted email was sent twice, or old access was used"
        email(yahoo["id"], 502)
        email(yahoo["id"], 502)
        assert sent == ["Bearer renewed", "abcdefgh"], "An unknown result was sent again"

        for box in (google, yahoo):
            left = call(f"{root}/{box['id']}/disconnect", {})
        assert left["items"] == []
        assert Google.withdrawn == 1, "Google kept the permission after a disconnect"
        email(google["id"], 404)

        follow_up(call)
    print("Personal mailbox connect, renew, send once, unknown result, follow-up and disconnect checks passed.")


if __name__ == "__main__":
    main_check()
