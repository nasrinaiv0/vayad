"""The deletion command: it looks before it acts, stops when it should, and can always be run again."""
from datetime import UTC, datetime
from types import SimpleNamespace
from typing import Any, Self
from uuid import UUID

import psycopg
import pytest

from services.api.apple_deletion import AppleDeletionSetup
from services.api.apple_revocation import REVOKE_URL, AppleSignInKey
from services.api.channels import accounts, semaphore, telegram, twilio, wire
from services.api.google_revocation import GOOGLE_REVOKE_URL
from services.api.mail_vault import MailCredentialKeys
from services.api.mailbox_vault import Access, MailboxBinding, OAuthAccess, PasswordAccess, seal
from services.api.provider_http import ProviderTransportError
from tools import delete_account

REQUEST = "a3000000-0000-4000-8000-000000000001"
OWNER = UUID("a1000000-0000-4000-8000-000000000001")
EMAIL = "someone@example.test"
LOCAL = "postgresql://privacy_job:x@127.0.0.1/vayad"
LIVE = "postgresql://privacy_job:x@db.fixture.example/postgres"
KEYS = MailCredentialKeys(1, {1: b"m" * 32})
APPLE = AppleDeletionSetup(AppleSignInKey("DEF123GHIJ", "ABC123DEFG", "com.nasrinai.vayad", "pem"), b"k" * 32)
OAUTH = OAuthAccess(access="a", refresh="google.secret", expires_at=datetime(2026, 1, 1, tzinfo=UTC), scopes=[])
BOT = telegram.TelegramAccess(token="123456789:secret-" + "t" * 30)
PASSWORD = PasswordAccess(host="smtp.example.test", port=465, username="u", password="app.secret")
REPORT: dict[str, Any] = {
    "account": True, "status": "in_review", "due_on": "2027-01-24", "stops": {}, "email": EMAIL,
    "removes": {"public.invoice_drafts": 12, "public.workspace_clients": 5, "vayad_private.personal_mailboxes": 2, "vayad_private.new_table": 1},
    "unlinks": {"public.privacy_requests.requester_id": 2, "public.workspaces.created_by": 1}, "usage_records": 3, "shared_clients": 2,
    "own_businesses": 0, "history_names": 4, "kept_references": 1, "apple": True, "apple_grant": False}


class Database:
    """Answers the reviewer's three routines. supabase/tests/account-deletion.sql checks the real ones."""
    def __init__(self) -> None:
        self.report: dict[str, Any] | None = dict(REPORT)
        self.boxes: list[tuple[Any, ...]] = []
        self.messages: list[tuple[Any, ...]] = []
        self.grant: bytes | None = None
        self.erased: list[bool] = []
        self.refuse: str | None = None

    def __enter__(self) -> Self:
        return self

    def __exit__(self, *_: object) -> None: ...

    def execute(self, sql: str, params: tuple[Any, ...] = ()) -> SimpleNamespace:
        assert sql.count("%s") == len(params) and (not params or str(params[0]) == REQUEST)
        name = sql.partition("vayad_private.")[2].partition("(")[0]
        return SimpleNamespace(fetchone=lambda: getattr(self, name)(*params[1:]), 
                               fetchall=lambda: {"deletion_mailboxes": self.boxes, "deletion_message_accounts": self.messages}[name])

    def deletion_report(self) -> tuple[Any]:
        return (self.report,)

    def read_apple_deletion_grant(self) -> tuple[Any]:
        return (self.grant,)

    def forget_apple_deletion_grant(self) -> tuple[bool]:
        self.grant = None
        return (True,)

    def erase_account(self, keep: bool) -> tuple[Any]:
        if self.refuse:
            raise psycopg.errors.ObjectNotInPrerequisiteState(self.refuse)
        assert self.report is not None and self.grant is None
        self.erased.append(keep)
        self.report = {"account": False, "status": "completed", "due_on": "2027-01-24", "apple_grant": False, "told": False}
        return (self.report,)


class World:
    def __init__(self, monkeypatch: pytest.MonkeyPatch) -> None:
        self.db = Database()
        self.sent: list[tuple[str, bytes]] = []
        self.asked: list[wire.Call] = []
        self.status = 200
        self.typed = f"delete {REQUEST[:8]}"
        monkeypatch.setenv("VAYAD_PRIVACY_DATABASE_URL", LOCAL)
        monkeypatch.setattr(delete_account, "reviewer_database", lambda url: self.db)
        monkeypatch.setattr(delete_account, "transport", self)
        monkeypatch.setattr(delete_account, "message_wire", self.ask)
        monkeypatch.setattr(delete_account, "credential_keys", lambda: KEYS)
        monkeypatch.setattr(delete_account, "apple_deletion_setup", lambda: APPLE)
        monkeypatch.setattr(AppleSignInKey, "client_secret", lambda *_: "signed")
        monkeypatch.setattr("builtins.input", lambda *_: self.typed)

    def post(self, url: str, *, headers: dict[str, str], body: bytes) -> tuple[int, dict[str, str], bytes]:
        self.sent.append((url, body))
        if self.status == 0:
            raise ProviderTransportError("google.secret")
        return self.status, {}, b""

    def ask(self, call: wire.Call) -> wire.Reply:
        self.asked.append(call)
        if self.status == 0:
            raise wire.NoAnswer(sent=True)
        return wire.Reply(self.status, b"{}")

    def message_account(self, n: int, access: accounts.Access, *, elsewhere: bool = False) -> None:
        account = UUID(int=n)
        self.db.messages.append((account, OWNER, access.provider, accounts.seal(KEYS, accounts.Binding(OWNER, account, access.provider), access), elsewhere))

    def mailbox(self, n: int, provider: str, access: Access, *, elsewhere: bool = False) -> None:
        box, address = UUID(int=n), f"studio-{n}@example.test"
        envelope = seal(KEYS, MailboxBinding(OWNER, box, provider, address), access)  # type: ignore[arg-type]
        self.db.boxes.append((box, OWNER, provider, address, envelope, elsewhere))


@pytest.fixture
def world(monkeypatch: pytest.MonkeyPatch) -> World:
    return World(monkeypatch)


def run(capsys: pytest.CaptureFixture[str], *arguments: str) -> tuple[int, str]:
    code = delete_account.main([REQUEST, *arguments])
    out, err = capsys.readouterr()
    text = out + err
    # Never a person's address, account number or stored access, whatever happens.
    for private in (EMAIL, "studio-", str(OWNER), "secret"):
        assert private not in text
    return code, text


def test_it_only_looks_unless_asked(world: World, capsys: pytest.CaptureFixture[str]) -> None:
    world.mailbox(1, "gmail", OAUTH)
    code, text = run(capsys)
    assert code == 0 and world.db.erased == [] and world.sent == []
    assert "Drafts: 12" in text and "Clients: 3" in text and "vayad_private.new_table: 1" in text and "2027-01-24" in text
    assert "Nothing was changed" in text and "--carry-out" in text


def test_it_deletes_after_a_typed_confirmation_and_says_what_stays(world: World, capsys: pytest.CaptureFixture[str]) -> None:
    world.mailbox(1, "gmail", OAUTH)
    world.mailbox(2, "gmail", OAUTH, elsewhere=True)
    world.mailbox(3, "outlook", OAUTH)
    world.mailbox(4, "yahoo", PASSWORD)
    code, text = run(capsys, "--carry-out")
    assert code == 0 and world.db.erased == [False]
    assert world.sent == [(GOOGLE_REVOKE_URL, b"token=google.secret")]
    for words in ("The account is deleted", "2 shared clients", "Apple Account", "Microsoft", "app password", "Google", "Write to the person"):
        assert words in text


def test_a_wrong_answer_changes_nothing(world: World, capsys: pytest.CaptureFixture[str], monkeypatch: pytest.MonkeyPatch) -> None:
    world.mailbox(1, "gmail", OAUTH)
    for answer in ("", "yes", "delete", "delete a3000001"):
        world.typed = answer
        assert run(capsys, "--carry-out")[0] == 1

    def closed(*_: object) -> str:
        raise EOFError
    monkeypatch.setattr("builtins.input", closed)
    assert run(capsys, "--carry-out")[0] == 1
    assert world.db.erased == [] and world.sent == []


def test_a_database_that_is_not_on_this_computer_needs_its_own_word(
    world: World, capsys: pytest.CaptureFixture[str], monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("VAYAD_PRIVACY_DATABASE_URL", LIVE)
    opened: list[str] = []

    def connect(url: str) -> Database:
        opened.append(url)
        return world.db
    monkeypatch.setattr(delete_account, "reviewer_database", connect)
    for arguments in ((), ("--carry-out",)):
        code, text = run(capsys, *arguments)
        assert code == 2 and "--live" in text and "db.fixture.example" not in text
    assert opened == []
    assert run(capsys, "--live")[0] == 0 and world.db.erased == []
    assert run(capsys, "--live", "--carry-out")[0] == 1 and world.db.erased == []  # the shorter words are not enough here
    world.typed = f"delete {REQUEST[:8]} on the live service"
    assert run(capsys, "--live", "--carry-out")[0] == 0 and world.db.erased == [False]


@pytest.mark.parametrize(("stops", "words"), [
    ({"not_in_review": "received"}, "Start the review"), ({"on_hold": "dispute"}, "On hold"), ({"console_owner": 1}, "runs Vayad"),
    ({"backup_copy": 1}, "vayad_backup"), ({"business_needs_owner": 2}, "another owner"), ({"business_has_invoices": 1}, "--keep-business-records"),
    ({"stored_files": 3}, "files"), ({"no_delete_rule": "vayad_private.x"}, "vayad_private.x"), ({"no_right_to_delete": 1}, "right"),
    ({"something_new": 1}, "something_new"),
])
def test_what_stops_it_is_said_before_anything_is_withdrawn(
    world: World, capsys: pytest.CaptureFixture[str], stops: dict[str, object], words: str,
) -> None:
    assert world.db.report is not None
    world.db.report["stops"] = stops
    world.mailbox(1, "gmail", OAUTH)
    code, text = run(capsys, "--carry-out")
    assert code == 1 and words in text and world.sent == [] and world.db.erased == []


def test_invoices_of_a_business_are_kept_only_by_decision(world: World, capsys: pytest.CaptureFixture[str]) -> None:
    assert world.db.report is not None
    world.db.report["stops"] = {"business_has_invoices": 1}
    code, text = run(capsys, "--carry-out", "--keep-business-records")
    assert code == 0 and world.db.erased == [True] and "issued invoices" in text


def test_apple_is_disconnected_first(world: World, capsys: pytest.CaptureFixture[str], monkeypatch: pytest.MonkeyPatch) -> None:
    assert world.db.report is not None
    world.db.report["apple_grant"] = True
    world.db.grant = APPLE.seal(UUID(REQUEST), "app", "apple.secret")
    world.status = 500
    assert run(capsys, "--carry-out")[0] == 1 and world.db.erased == [] and world.db.grant is not None
    monkeypatch.setattr(delete_account, "apple_deletion_setup", lambda: None)
    code, text = run(capsys, "--carry-out")
    assert code == 1 and "VAYAD_APPLE" in text and world.db.erased == []
    monkeypatch.setattr(delete_account, "apple_deletion_setup", lambda: APPLE)
    world.status = 200
    code, text = run(capsys, "--carry-out")
    assert code == 0 and world.db.erased == [False] and world.sent[-1][0] == REVOKE_URL and "Apple is disconnected" in text


def test_google_must_answer_before_the_account_goes(world: World, capsys: pytest.CaptureFixture[str], monkeypatch: pytest.MonkeyPatch) -> None:
    world.mailbox(1, "gmail", OAUTH)
    for status in (0, 500, 429):
        world.status = status
        code, text = run(capsys, "--carry-out")
        assert code == 1 and "again" in text and world.db.erased == []
    monkeypatch.setattr(delete_account, "credential_keys", lambda: None)
    code, text = run(capsys, "--carry-out")
    assert code == 1 and "VAYAD_MAIL_CREDENTIAL_KEYS" in text and world.db.erased == []
    monkeypatch.setattr(delete_account, "credential_keys", lambda: KEYS)
    world.status = 400  # already withdrawn, for example by an earlier run
    assert run(capsys, "--carry-out")[0] == 0 and world.db.erased == [False]


def test_access_that_cannot_be_opened_is_left_to_the_person(world: World, capsys: pytest.CaptureFixture[str]) -> None:
    world.mailbox(1, "gmail", OAUTH)
    world.db.boxes[0] = (*world.db.boxes[0][:4], b"\x01" * 64, False)
    code, text = run(capsys, "--carry-out")
    assert code == 0 and world.sent == [] and world.db.erased == [False] and "Google" in text


def test_a_bot_stops_calling_vayad_before_the_account_goes(world: World, capsys: pytest.CaptureFixture[str], monkeypatch: pytest.MonkeyPatch) -> None:
    world.message_account(1, BOT)
    code, text = run(capsys)
    assert code == 0 and "Telegram stops" in text and world.asked == []
    for status in (0, 429, 503):
        world.status = status
        code, text = run(capsys, "--carry-out")
        assert code == 1 and "Telegram didn't confirm" in text and world.db.erased == []
    monkeypatch.setattr(delete_account, "credential_keys", lambda: None)
    code, text = run(capsys, "--carry-out")
    assert code == 1 and "VAYAD_MAIL_CREDENTIAL_KEYS" in text and world.db.erased == []
    monkeypatch.setattr(delete_account, "credential_keys", lambda: KEYS)
    world.status = 200
    code, text = run(capsys, "--carry-out")
    assert code == 0 and world.db.erased == [False] and world.asked[-1].url.endswith("/deleteWebhook") and "BotFather" not in text


def test_a_bot_that_cannot_be_reached_from_here_is_left_to_the_person(world: World, capsys: pytest.CaptureFixture[str]) -> None:
    world.message_account(1, BOT)
    world.status = 401  # the token was changed in BotFather
    code, text = run(capsys, "--carry-out")
    assert code == 0 and world.db.erased == [False] and "BotFather" in text


def test_a_bot_that_another_account_uses_keeps_working(world: World, capsys: pytest.CaptureFixture[str]) -> None:
    world.message_account(1, BOT, elsewhere=True)
    code, text = run(capsys, "--carry-out")
    assert code == 0 and world.asked == [] and world.db.erased == [False] and "BotFather" not in text


def test_what_is_left_at_a_message_service_is_named(world: World, capsys: pytest.CaptureFixture[str]) -> None:
    world.message_account(1, twilio.TwilioAccess(account="AC" + "0" * 32, token="1" * 32, sender="LUNA"))
    world.message_account(2, semaphore.SemaphoreAccess(key="secret" + "0" * 26, sender="LUNA"))
    code, text = run(capsys, "--carry-out")
    assert code == 0 and world.asked == [] and "Twilio: they" in text and all(name not in text for name in ("LINE", "WhatsApp", "Semaphore"))


def test_running_again_is_safe(world: World, capsys: pytest.CaptureFixture[str]) -> None:
    assert run(capsys, "--carry-out")[0] == 0
    code, text = run(capsys, "--carry-out")
    assert code == 0 and "already" in text and world.db.erased == [False]
    # Removed by hand in the sign-in service: only the request is left to finish.
    world.db.report = {"account": False, "status": "in_review", "due_on": "2027-01-24", "apple_grant": False, "told": False}
    assert run(capsys)[0] == 0 and world.db.erased == [False]
    assert run(capsys, "--carry-out")[0] == 0 and world.db.erased == [False, False]


def test_a_change_in_between_is_reported_and_nothing_is_lost(world: World, capsys: pytest.CaptureFixture[str]) -> None:
    world.db.refuse = "The deletion was stopped"
    code, text = run(capsys, "--carry-out")
    assert code == 1 and "Nothing was deleted" in text


def test_wrong_use(world: World, capsys: pytest.CaptureFixture[str], monkeypatch: pytest.MonkeyPatch) -> None:
    for arguments in ([], ["1"], [REQUEST, REQUEST], [REQUEST, "--force"]):
        assert delete_account.main(arguments) == 2
    capsys.readouterr()
    world.db.report = None
    code, text = run(capsys)
    assert code == 2 and "No account deletion request" in text
    for url in ("", "host=127.0.0.1", "postgresql://a@b.example,c.example/x"):
        monkeypatch.setenv("VAYAD_PRIVACY_DATABASE_URL", url)
        assert run(capsys)[0] == 2
