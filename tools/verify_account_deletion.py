"""Exercise manual and scheduled deletion from start to end with the real command and a disposable database.

Google, Apple and Telegram are stand-ins in this process. No network request is made.
Usage: python -m tools.verify_account_deletion "administrator connection" "postgresql://reviewer login"
"""
import base64
import contextlib
import io
import json
import os
import sys
from datetime import UTC, datetime
from pathlib import Path
from unittest.mock import patch
from uuid import UUID

import psycopg
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import Encoding, NoEncryption, PrivateFormat

from services.api import deletion_runner
from services.api.apple_deletion import apple_deletion_setup
from services.api.apple_revocation import AppleRevocationError
from services.api.channels import accounts, telegram, wire
from services.api.mail_connections import credential_keys
from services.api.mailbox_vault import MailboxBinding, OAuthAccess, seal
from tools import delete_account, privacy_database

ADMIN, REVIEWER = sys.argv[1:]
OWNER = UUID("f1000000-0000-4000-8000-000000000001")
REQUEST = UUID("f2000000-0000-4000-8000-000000000001")
BOX = UUID("f3000000-0000-4000-8000-000000000001")
BOT = UUID("f4000000-0000-4000-8000-000000000001")
EMAIL, STUDIO = "leaving@example.test", "studio@leaving.example.test"
ENV = {
    "VAYAD_PRIVACY_DATABASE_URL": REVIEWER, "VAYAD_MAIL_CREDENTIAL_KEYS": "1:" + base64.urlsafe_b64encode(b"m" * 32).decode(),
    "VAYAD_MAIL_CREDENTIAL_ACTIVE_KEY": "1", "VAYAD_APPLE_TEAM_ID": "DEF123GHIJ", "VAYAD_APPLE_KEY_ID": "ABC123DEFG",
    "VAYAD_APPLE_GRANT_KEY": base64.urlsafe_b64encode(b"k" * 32).decode(),
    "VAYAD_APPLE_PRIVATE_KEY": ec.generate_private_key(ec.SECP256R1()).private_bytes(Encoding.PEM, PrivateFormat.PKCS8, NoEncryption()).decode(),
}


class Providers:
    status = 200

    def __init__(self) -> None:
        self.asked: list[str] = []

    def post(self, url: str, *, headers: dict[str, str], body: bytes) -> tuple[int, dict[str, str], bytes]:
        self.asked.append(url)
        return self.status, {}, b""

    def ask(self, call: wire.Call) -> wire.Reply:
        self.asked.append(call.url)
        return wire.Reply(self.status, b'{"ok":true}')


def prepare(db: psycopg.Connection[tuple[object, ...]], *, manual: bool = True) -> None:
    keys, apple = credential_keys(), apple_deletion_setup()
    assert keys is not None and apple is not None
    access = OAuthAccess(access="a", refresh="google.key", expires_at=datetime(2026, 1, 1, tzinfo=UTC), scopes=[])
    db.execute("insert into auth.users(id, email, created_at) values (%s, %s, now())", (OWNER, EMAIL))
    db.execute("insert into auth.identities(provider_id, user_id, provider) values ('apple-leaving', %s, 'apple')", (OWNER,))
    db.execute("insert into public.invoice_drafts(owner_id, currency, items) values (%s, 'PHP', '[{\"quantity\":\"1\",\"unit_price\":\"10.00\"}]')", (OWNER,))
    db.execute("insert into vayad_private.personal_mailboxes(id, owner_id, provider, address, credential) values (%s, %s, 'gmail', %s, %s)",
               (BOX, OWNER, STUDIO, seal(keys, MailboxBinding(OWNER, BOX, "gmail", STUDIO), access)))
    bot = telegram.TelegramAccess(token="123456789:" + "t" * 35)
    db.execute("""insert into vayad_private.message_accounts(id, owner_id, channel, provider, name, address, credential, waiting)
        values (%s, %s, 'telegram', 'telegram', 'Leaving', '@leaving_bot', %s, false)""",
               (BOT, OWNER, accounts.seal(keys, accounts.Binding(OWNER, BOT, "telegram"), bot)))
    if not manual:
        return
    db.execute("insert into public.privacy_requests(id, requester_id, kind) values (%s, %s, 'account_deletion')", (REQUEST, OWNER))
    db.execute("insert into vayad_private.apple_deletion_grants(request_id, envelope) values (%s, %s)", (REQUEST, apple.seal(REQUEST, "web", "apple.key")))
    db.execute("update public.privacy_requests set status = 'in_review' where id = %s", (REQUEST,))


def verify_copy_hold(admin: delete_account.Database, providers: Providers) -> None:
    """A global hold must stop a heartbeat with either an empty queue or a due account."""
    preflight = (Path(__file__).resolve().parents[1] / "supabase/operations/deletion-preflight.sql").read_text()
    heartbeat = "select last_run_at from vayad_private.deletion_worker_state"
    previous = admin.execute(heartbeat).fetchone()
    assert admin.execute(preflight).fetchone() == (0, True, True)
    # Model a retained copy without touching a deployed schema or a real account.
    # Use the same session so our transactional DDL stays private and rolls back.
    with admin.transaction(force_rollback=True):
        admin.execute("create schema vayadxbackup_unrelated")
        assert admin.execute(preflight).fetchone() == (0, True, True)
        admin.execute("create schema vayad_backup_worker_fixture")
        assert admin.execute(preflight).fetchone() == (1, True, True)
        admin.execute("set local session authorization synthetic_scheduled_worker")
        try:
            deletion_runner.process(admin)
        except ValueError as error:
            assert str(error) == deletion_runner.UNAVAILABLE
        else:
            raise AssertionError("A retained copy let the worker report a healthy poll")
        admin.execute("set local session authorization default")
        assert admin.execute(heartbeat).fetchone() == previous
        assert providers.asked == []
    assert admin.execute(preflight).fetchone() == (0, True, True)


def scheduled(admin: delete_account.Database, providers: Providers) -> None:
    """Run the real worker under a restricted session in the restored CI database only."""
    providers.asked.clear()
    admin.execute("create role synthetic_scheduled_worker login noinherit")
    admin.execute("grant vayad_deletion_runner to synthetic_scheduled_worker with admin false, inherit false, set true")
    verify_copy_hold(admin, providers)
    with psycopg.connect(ADMIN, autocommit=True) as worker:
        worker.execute("set session authorization synthetic_scheduled_worker")
        assert not deletion_runner.process(worker)
        prepare(admin, manual=False)
        admin.execute("insert into auth.sessions(id,user_id,aal) values (%s,%s,'aal1')", (OWNER, OWNER))
        with admin.transaction():
            admin.execute("set local role authenticated")
            claims = json.dumps({"session_id": str(OWNER), "role": "authenticated", "is_anonymous": False, "aal": "aal1"})
            admin.execute("select set_config('request.jwt.claim.sub',%s,true), set_config('request.jwt.claims',%s,true)",
                          (str(OWNER), claims))
            status = admin.execute("select public.schedule_account_deletion()").fetchone()
            assert status and isinstance(status[0], dict) and status[0]["status"] == "pending"
            request = UUID(status[0]["request_id"])
        apple = apple_deletion_setup()
        assert apple
        admin.execute("insert into vayad_private.apple_deletion_grants(request_id,envelope) values (%s,%s)",
                      (request, apple.seal(request, "web", "apple.key")))
        assert not deletion_runner.process(worker) and providers.asked == []
        admin.execute("update vayad_private.privacy_cases set delete_at=clock_timestamp() where request_id=%s", (request,))
        verify_copy_hold(admin, providers)
        providers.status = 503
        try:
            deletion_runner.process(worker)
        except AppleRevocationError:
            pass
        else:
            raise AssertionError("Apple did not confirm revocation")
        assert not deletion_runner.process(worker) and len(providers.asked) == 1
        assert admin.execute("select count(*) from public.invoice_drafts where owner_id=%s", (OWNER,)).fetchone() == (1,)
        providers.status = 200
        admin.execute("update vayad_private.privacy_cases set retry_at=clock_timestamp() where request_id=%s", (request,))
        assert deletion_runner.process(worker)
        assert not deletion_runner.process(worker)
        assert [url.rpartition("/")[2] for url in providers.asked] == ["revoke"] * 3 + ["deleteWebhook"]
        assert admin.execute("select count(*) from auth.users where id=%s", (OWNER,)).fetchone() == (0,)
        assert admin.execute("select count(*) from public.invoice_drafts where owner_id=%s", (OWNER,)).fetchone() == (0,)
        assert admin.execute("""select status, notify_address from public.privacy_requests r
            join vayad_private.privacy_cases c on c.request_id=r.id where r.id=%s""", (request,)).fetchone() == ("completed", None)
    admin.execute("drop role synthetic_scheduled_worker")
    print("The scheduled worker waited for the deadline, backed off on outage, erased once and ignored replay.")


def main() -> None:
    database = "vayad_snapshot_rehearsal"
    reviewer = psycopg.conninfo.conninfo_to_dict(REVIEWER)
    if not privacy_database.is_on_this_computer(REVIEWER) or reviewer.get("dbname") != database:
        raise RuntimeError("Use the disposable local reviewer database only")
    providers = Providers()

    def run(*options: str) -> tuple[int, str]:
        said = io.StringIO()
        with contextlib.redirect_stdout(said), contextlib.redirect_stderr(said):
            code = delete_account.main([str(REQUEST), *options])
        for private in (EMAIL, STUDIO, str(OWNER), "google.key", "apple.key"):
            assert private not in said.getvalue(), "The command printed personal data"
        return code, said.getvalue()

    with (patch.dict(os.environ, ENV), patch.object(delete_account, "transport", providers), patch.object(delete_account, "message_wire", providers.ask),
          patch("builtins.input", lambda *_: f"delete {str(REQUEST)[:8]}"), psycopg.connect(ADMIN, autocommit=True) as admin):
        if (admin.info.dbname != database or str(admin.info.port) != reviewer.get("port", "5432")
                or (admin.info.host not in ("localhost", "127.0.0.1") and not admin.info.host.startswith("/"))):
            raise RuntimeError("Use the disposable local snapshot database only")
        prepare(admin)

        def left() -> object:
            row = admin.execute("""select (select count(*) from auth.users where id = %s), (select count(*) from public.invoice_drafts where owner_id = %s),
                (select count(*) from vayad_private.apple_deletion_grants where request_id = %s),
                (select status from public.privacy_requests where id = %s)""", (OWNER, OWNER, REQUEST, REQUEST)).fetchone()
            return row

        code, text = run()
        assert code == 0 and "Drafts: 1" in text and providers.asked == [] and left() == (1, 1, 1, "in_review"), text
        providers.status = 503
        assert run("--carry-out")[0] == 1 and left() == (1, 1, 1, "in_review"), "Something was deleted although Apple didn't answer"
        providers.status = 200
        code, text = run("--carry-out")
        assert code == 0 and "The account is deleted" in text and left() == (0, 0, 0, "completed"), text
        assert [url.rpartition("/")[2] for url in providers.asked] == ["revoke"] * 3 + ["deleteWebhook"]
        assert run("--carry-out")[0] == 0 and len(providers.asked) == 4 and left() == (0, 0, 0, "completed")
        told = admin.execute("select notify_address from vayad_private.privacy_cases where request_id = %s", (REQUEST,)).fetchone()
        assert told == (EMAIL,), "The address to confirm to is missing"
        admin.execute("delete from public.privacy_requests where id = %s", (REQUEST,))
        scheduled(admin, providers)
    print("One account was deleted from start to end: it looked first, waited for Apple, Google and Telegram, and could be run again.")


if __name__ == "__main__":
    main()
