"""A stand-in for the mailbox tables. supabase/tests/personal-mailboxes.sql checks the real functions."""
from collections.abc import Iterator
from contextlib import contextmanager
from types import SimpleNamespace
from typing import Any
from uuid import UUID

import psycopg

from services.api.auth import VerifiedPrincipal
from services.api.tests.test_mail_connections import key

SUBJECT = "11111111-1111-4111-8111-111111111111"
SESSION = "22222222-2222-4222-8222-222222222222"
ENV = {
    "VAYAD_MAILBOXES_ENABLED": "1", "VAYAD_PUBLIC_ORIGIN": "https://vayad.example", "VAYAD_MAIL_STATE_KEY": key(),
    "VAYAD_MAILBOX_DATABASE_URL": "postgresql://vayad_mailbox_login.abcdefghijklmnopqrst:x@db.fixture.example/fixtures",
    "VAYAD_MAIL_CREDENTIAL_KEYS": "1:" + key(), "VAYAD_MAIL_CREDENTIAL_ACTIVE_KEY": "1",
    "VAYAD_GMAIL_CLIENT_ID": "fixture-client", "VAYAD_GMAIL_CLIENT_SECRET": "fixture-secret",
    "VAYAD_OUTLOOK_CLIENT_ID": "fixture-client", "VAYAD_OUTLOOK_CLIENT_SECRET": "fixture-secret",
}
FOLLOW_UP_ENV = {
    "VAYAD_FOLLOW_UPS_ENABLED": "1", "VAYAD_GMAIL_READING_ENABLED": "1",
    "VAYAD_FOLLOW_UP_DATABASE_URL": "postgresql://vayad_follow_up_login.abcdefghijklmnopqrst:x@db.fixture.example/fixtures",
}


def person(**changes: Any) -> VerifiedPrincipal:
    values: dict[str, Any] = {"subject": SUBJECT, "workspace": f"personal:{SUBJECT}", "premium": True, "email": "owner@example.test",
                              "role": "owner", "session_id": SESSION, "assurance": "aal1"}
    return VerifiedPrincipal(**(values | changes))


class Tables:
    """Answers `select vayad_private.<function>(...)` from memory, one account at a time."""
    def __init__(self) -> None:
        self.states: set[tuple[str, bytes]] = set()
        self.boxes: dict[UUID, dict[str, Any]] = {}
        self.claims: dict[bytes, bool] = {}
        self.recipients: list[tuple[bytes, bool]] = []
        self.over: str | None = None  # the day's limit this account has reached
        self.asked: dict[bytes, str] = {}
        self.follow_ups: dict[bytes, dict[str, Any]] = {}
        self.paused = False
        self.attempts = 0
        self.calls: list[str] = []
        self.failure: Exception | None = None
        self.open = 0
        self.elsewhere: set[str] = set()
        self.said_no: set[str] = set()  # addresses of clients who want no reminders

    @contextmanager
    def connect(self, *_: object, **__: object) -> Iterator[Tables]:
        self.open += 1
        try:
            yield self
        finally:
            self.open -= 1

    def execute(self, sql: str, params: tuple[Any, ...] = ()) -> SimpleNamespace:
        if "vayad_private." not in sql:
            return SimpleNamespace(fetchone=lambda: (True,))
        name = sql.split("vayad_private.")[1].split("(")[0]
        self.calls.append(name)
        if self.failure:
            raise self.failure
        assert sql.count("%s") == len(params) and str(params[0]) == SUBJECT and str(params[1]) == SESSION and params[2] == "aal1"
        row = getattr(self, name)(*params[3:])
        return SimpleNamespace(fetchone=lambda: row)

    def begin_mailbox_oauth(self, provider: str, digest: bytes) -> tuple[None]:
        self.states = {(provider, digest)}
        return (None,)

    def complete_mailbox_oauth(self, provider: str, digest: bytes) -> tuple[bool]:
        found = (provider, digest) in self.states
        self.states.discard((provider, digest))
        return (found,)

    def begin_mailbox_check(self) -> tuple[bool]:
        self.attempts += 1
        return (self.attempts <= 10,)

    @staticmethod
    def view(row: dict[str, Any]) -> dict[str, Any]:
        return {"id": str(row["id"]), "provider": row["provider"], "address": row["address"], "ready": not row["refused"],
                "connected_at": "2026-12-23T08:00:00+00:00", "reads_version": row.get("reads_version")}

    def save_mailbox(self, box: UUID, provider: str, address: str, credential: bytes) -> tuple[dict[str, Any]]:
        self.boxes = {k: v for k, v in self.boxes.items() if v["address"] != address}
        if len(self.boxes) >= 10:
            raise psycopg.errors.ProgramLimitExceeded("Mailbox limit reached")
        self.boxes[box] = {"id": box, "provider": provider, "address": address, "credential": credential, "refused": False}
        return (self.view(self.boxes[box]),)

    def list_mailboxes(self) -> tuple[list[dict[str, Any]]]:
        return ([self.view(row) for row in self.boxes.values()],)

    def read_mailbox(self, box: UUID) -> tuple[str, str, bytes, bool] | None:
        row = self.boxes.get(box)
        return (row["provider"], row["address"], row["credential"], row["refused"]) if row else None

    def refresh_mailbox(self, box: UUID, old: bytes, new: bytes) -> tuple[bool]:
        row = self.boxes.get(box)
        if row is None or row["credential"] != old:
            return (False,)
        row["credential"] = new
        return (True,)

    def flag_mailbox(self, box: UUID) -> tuple[None]:
        self.boxes[box]["refused"] = True
        return (None,)

    def remove_mailbox(self, box: UUID) -> tuple[bool]:
        return (self.boxes.pop(box, None) is not None,)

    def mailbox_held_elsewhere(self, address: str) -> tuple[bool]:
        return (address in self.elsewhere,)

    def claim_mailbox_send(self, digest: bytes, recipient: bytes, by_vayad: bool) -> tuple[str]:
        if digest in self.claims:
            return ("accepted" if self.claims[digest] else "unknown",)
        if self.over:
            return (self.over,)
        self.recipients.append((recipient, by_vayad))
        self.claims[digest] = False
        return ("new",)

    def finish_mailbox_send(self, digest: bytes, accepted: bool) -> tuple[None]:
        if accepted:
            self.claims[digest] = True
        elif not self.claims.get(digest):
            self.claims.pop(digest, None)
        return (None,)

    # ---- Follow-ups. supabase/tests/automatic-follow-ups.sql checks the real functions. ----

    def ask_mailbox_reading(self, digest: bytes, version: str) -> tuple[None]:
        self.asked[digest] = version
        return (None,)

    def asked_mailbox_reading(self, digest: bytes) -> tuple[str | None]:
        return (self.asked.get(digest),)

    def accept_mailbox_reading(self, box: UUID, version: str) -> tuple[dict[str, Any] | None]:
        row = self.boxes.get(box)
        if row is None:
            return (None,)
        row["reads_version"] = version
        return (self.view(row),)

    def list_follow_ups(self) -> tuple[dict[str, Any]]:
        return ({"paused": self.paused, "items": [self.follow_up_view(item) for item in self.follow_ups.values()]},)

    def follow_up_view(self, item: dict[str, Any]) -> dict[str, Any]:
        details = item["details"]
        if item["status"] == "active" and details["client_address"] in self.said_no:
            item = item | {"status": "paused", "reason": "stop"}
        return {"id": str(item["id"]), "mailbox": details["mailbox_address"], "client": details["client_address"], "label": details["label"],
                "amount": details["amount"], "due_date": details["due_date"], "status": item["status"], "reason": item["reason"],
                "problem": None, "checked_at": None, "more_time_at": None, "pay_on": None, "created_at": "2026-12-23T08:00:00+00:00",
                "next_on": min(step["send_on"] for step in item["steps"]), "last_sent_on": None}

    def start_follow_up(self, new: UUID, send: bytes, choice: bytes, version: str, details: Any, steps: Any) -> tuple[dict[str, Any]]:
        if not self.claims.get(send):
            raise psycopg.errors.NoDataFound("That email was not sent")
        if not any(b["address"] == details.obj["mailbox_address"] and b.get("reads_version") == version for b in self.boxes.values()):
            raise psycopg.errors.ObjectNotInPrerequisiteState("Reading is not accepted for that mailbox")
        item = self.follow_ups.setdefault(send, {"id": new, "choice": choice, "details": details.obj, "steps": steps.obj, "status": "active", "reason": None})
        return (self.follow_up_view(item),)

    def change_follow_up(self, item: UUID, action: str) -> tuple[bool]:
        for send, row in list(self.follow_ups.items()):
            if row["id"] == item:
                if action == "remove":
                    del self.follow_ups[send]
                else:
                    row["status"], row["reason"] = ("paused", "person") if action == "pause" else ("active", None)
                return (True,)
        return (action == "remove",)

    def pause_follow_ups(self, paused: bool) -> tuple[None]:
        self.paused = paused
        return (None,)
