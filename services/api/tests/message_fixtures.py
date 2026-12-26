"""A stand-in for the message tables. supabase/tests/message-channels.sql checks the real functions."""
from __future__ import annotations

import threading
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any
from unittest.mock import Mock

from services.api import channels
from services.api.channels import records
from services.api.tests.mailbox_fixtures import ENV
from services.api.tests.test_client_profiles import CLIENT, Database

MESSAGE_ENV = {name: ENV[name] for name in ("VAYAD_PUBLIC_ORIGIN", "VAYAD_MAIL_STATE_KEY", "VAYAD_MAIL_CREDENTIAL_KEYS", "VAYAD_MAIL_CREDENTIAL_ACTIVE_KEY")} | {
    "VAYAD_MESSAGES_DATABASE_URL": "postgresql://vayad_message_login.ref:x@db.fixture.example/fixtures",
    "VAYAD_MESSAGES_ENABLED": "1", **dict.fromkeys(channels.SWITCHES.values(), "1")}
PLAN = "ee000000-0000-4000-8000-000000000001"
AT = "2026-12-20T01:02:03+00:00"
ACCOUNT_IDS = {way: f"ea000000-0000-4000-8000-00000000000{n}" for n, way in enumerate(("telegram", "whatsapp", "line", "sms"), 1)}


def account(way: str = "telegram", **values: Any) -> dict[str, Any]:
    address = {"telegram": "@luna_bot", "whatsapp": "100200300400", "line": "@123abcde", "sms": "LUNA"}[way]
    return {"id": ACCOUNT_IDS[way], "channel": way, "provider": "semaphore" if way == "sms" else way, "name": "Luna reminders", "address": address, "details": {},
            "refused": False, "waiting": False, "connected_at": AT} | values


def agreement(way: str = "telegram", state: str = "agreed", **values: Any) -> dict[str, Any]:
    return {"id": f"eb000000-0000-4000-8000-00000000000{ACCOUNT_IDS[way][-1]}", "channel": way, "state": state, "asked_at": AT,
            "agreed_at": AT if state in ("agreed", "stopped") else None, "stopped_at": AT if state == "stopped" else None, "current": True} | values


class Answers:
    """Puts what the database would say into the fake that the client page's tests already use."""

    def __init__(self, db: Database) -> None:
        self.db, self.rows = db, dict[str, tuple[Any, ...] | None]()
        self.accounts: list[dict[str, Any]] = []
        self.client: dict[str, Any] | None = {"client": "Dirk", "phone": "+639000000001", "opted_out": False, "business": "NasrinAI Software Development", "ways": []}
        self.tries = 0
        self.open = False
        plain = db.execute

        def execute(sql: str, params: tuple[Any, ...]) -> Mock:
            assert sql.count("%s") == len(params)
            name = sql.split("vayad_private.")[1].split("(")[0]
            if name in self.rows:
                db.calls.append((name, params[3:]))
                return Mock(fetchone=Mock(return_value=self.rows[name]))
            db.answers |= {"list_message_accounts": self.accounts, "read_message_client": self.client, "begin_message_check": self.tries < 10}
            if name == "save_message_account":
                keys = ("id", "channel", "provider", "name", "address")
                saved = account(params[4]) | {key: str(value) for key, value in zip(keys, params[3:8], strict=True)} | {"waiting": params[10]}
                self.accounts[:] = [one for one in self.accounts if one["channel"] != params[4]] + [saved]
                db.answers[name] = saved
            return plain(sql, params)

        db.execute = execute  # type: ignore[method-assign]

    def called(self, name: str) -> list[tuple[Any, ...]]:
        return [values for told, values in self.db.calls if told == name]


class Job:
    """Answers the functions of the job's own role, one name at a time, and remembers what was asked."""

    def __init__(self, monkeypatch: Any) -> None:
        self.calls: list[tuple[str, tuple[Any, ...]]] = []
        self.answers: dict[str, Any] = {}
        self.here = threading.local()
        self.failure: Exception | None = None
        monkeypatch.setattr(records, "psycopg", Mock(connect=self.connect))
        monkeypatch.setattr(records, "verify_worker_login", Mock())
        monkeypatch.setattr(records, "set_worker_role", Mock())

    @property
    def open(self) -> int:
        """The connections of this thread. Another run may well have one open while a service answers this one."""
        return getattr(self.here, "open", 0)

    @contextmanager
    def connect(self, *_: object, **options: object) -> Iterator[Job]:
        assert options["sslmode"] == "verify-full"
        if self.failure:
            raise self.failure
        self.here.open = self.open + 1
        try:
            yield self
        finally:
            self.here.open = self.open - 1

    def execute(self, sql: str, params: tuple[Any, ...] = ()) -> Any:
        if "vayad_private." not in sql:
            return None
        assert sql.count("%s") == len(params)
        name = sql.split("vayad_private.")[1].split("(")[0]
        self.calls.append((name, params))
        answer = self.answers[name]
        row = answer(*params) if callable(answer) else answer
        return Mock(fetchone=Mock(return_value=row))

    def called(self, name: str) -> list[tuple[Any, ...]]:
        return [params for told, params in self.calls if told == name]


__all__ = ["ACCOUNT_IDS", "AT", "CLIENT", "MESSAGE_ENV", "PLAN", "Answers", "Job", "account", "agreement"]
