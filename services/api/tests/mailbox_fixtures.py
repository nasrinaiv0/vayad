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
    "VAYAD_MAILBOX_DATABASE_URL": "postgresql://vayad_mailbox_login.ref:x@db.fixture.example/fixtures",
    "VAYAD_MAIL_CREDENTIAL_KEYS": "1:" + key(), "VAYAD_MAIL_CREDENTIAL_ACTIVE_KEY": "1",
    "VAYAD_GMAIL_CLIENT_ID": "fixture-client", "VAYAD_GMAIL_CLIENT_SECRET": "fixture-secret",
    "VAYAD_OUTLOOK_CLIENT_ID": "fixture-client", "VAYAD_OUTLOOK_CLIENT_SECRET": "fixture-secret",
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
        self.attempts = 0
        self.calls: list[str] = []
        self.failure: Exception | None = None
        self.open = 0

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
                "connected_at": "2026-12-23T08:00:00+00:00"}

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

    def claim_mailbox_send(self, digest: bytes) -> tuple[str]:
        if digest in self.claims:
            return ("accepted" if self.claims[digest] else "unknown",)
        self.claims[digest] = False
        return ("new",)

    def finish_mailbox_send(self, digest: bytes, accepted: bool) -> tuple[None]:
        if accepted:
            self.claims[digest] = True
        elif not self.claims.get(digest):
            self.claims.pop(digest, None)
        return (None,)
