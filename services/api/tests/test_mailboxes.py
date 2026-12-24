"""Connecting a person's own mailbox: whose it is, what is stored, and what each failure says."""
import json
import logging
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from typing import Any
from urllib.parse import parse_qs, urlsplit
from uuid import UUID

import psycopg
import pytest
from fastapi.testclient import TestClient

from services.api import mailbox_store, mailboxes, main
from services.api.auth import VerifiedPrincipal, checked_identity
from services.api.mail import GMAIL_SCOPES
from services.api.mailbox_smtp import SignInRefused, Unreachable
from services.api.mailbox_vault import MailboxBinding, OAuthAccess, PasswordAccess, unseal
from services.api.tests.mailbox_fixtures import ENV, SUBJECT, Tables, person
from services.api.tests.test_mail_connections import id_token

PATH = "/api/v1/mailboxes"
YAHOO = {"provider": "yahoo", "address": "Studio@Yahoo.com", "password": "abcd efgh ijkl mnop"}
OTHER = {"provider": "other", "address": "me@studio.example", "password": "p@ss word", "server": {"host": "smtp.studio.example", "port": 587}}


class World:
    def __init__(self) -> None:
        self.tables = Tables()
        self.user: VerifiedPrincipal | None = person()
        self.checked: list[PasswordAccess] = []
        self.refuse: Exception | None = None
        self.tokens: dict[str, Any] = {
            "access_token": "fresh-access", "refresh_token": "fresh-refresh", "expires_in": 3600, "token_type": "Bearer",
            "scope": " ".join(GMAIL_SCOPES), "id_token": id_token(exp=int((datetime.now(UTC) + timedelta(hours=1)).timestamp()))}
        self.exchanges: list[dict[str, list[str]]] = []
        self.http = TestClient(main.app, base_url="https://localhost")

    def check(self, access: PasswordAccess) -> None:
        assert self.tables.open == 0, "no database connection is held while a mail server answers"
        self.checked.append(access)
        if self.refuse:
            raise self.refuse

    def post(self, url: str, *, headers: dict[str, str], body: bytes) -> tuple[int, dict[str, str], bytes]:
        assert self.tables.open == 0
        self.exchanges.append(parse_qs(body.decode()))
        return 200, {}, json.dumps(self.tokens).encode()

    def call(self, path: str, body: object = None) -> tuple[int, Any]:
        answer = self.http.get(PATH + path) if body is None else self.http.post(PATH + path, json=body)
        return answer.status_code, answer.json()

    def access(self) -> PasswordAccess | OAuthAccess:
        [row] = self.tables.boxes.values()
        setup = mailbox_store.mailbox_setup()
        assert setup is not None
        return unseal(setup.keys, MailboxBinding(UUID(SUBJECT), row["id"], row["provider"], row["address"]), row["credential"])


@pytest.fixture
def world(monkeypatch: pytest.MonkeyPatch) -> Iterator[World]:
    state = World()
    for name, value in ENV.items():
        monkeypatch.setenv(name, value)
    monkeypatch.setattr(psycopg, "connect", state.tables.connect)
    monkeypatch.setattr(mailboxes, "check", state.check)
    monkeypatch.setattr(mailboxes, "transport", state)
    main.app.dependency_overrides[checked_identity] = lambda: state.user
    yield state
    main.app.dependency_overrides.pop(checked_identity, None)


def test_an_app_password_is_tried_then_stored_sealed(world: World) -> None:
    status, box = world.call("/password", YAHOO)
    assert status == 200 and box["address"] == "studio@yahoo.com" and box["ready"] is True
    [tried] = world.checked
    assert (tried.host, tried.port, tried.username, tried.password) == ("smtp.mail.yahoo.com", 465, "studio@yahoo.com", "abcdefghijklmnop")
    assert world.access() == tried
    [row] = world.tables.boxes.values()
    assert b"abcd" not in row["credential"]
    assert world.call("")[1]["items"] == [box] and "abcd" not in json.dumps(world.call("")[1])


def test_each_kind_of_mailbox_uses_its_own_server(world: World) -> None:
    world.call("/password", {**YAHOO, "provider": "icloud", "address": "me@icloud.com"})
    world.call("/password", OTHER)
    assert [(c.host, c.port, c.password) for c in world.checked] == [
        ("smtp.mail.me.com", 587, "abcdefghijklmnop"), ("smtp.studio.example", 587, "p@ss word")]


@pytest.mark.parametrize(("body", "expected"), [
    ({**YAHOO, "server": {"host": "smtp.evil.example", "port": 465}}, 422), ({**OTHER, "server": None}, 422),
    ({**OTHER, "server": {"host": "127.0.0.1", "port": 465}}, 422), ({**OTHER, "server": {"host": "smtp.studio.example", "port": 25}}, 422),
    ({**YAHOO, "address": "a@b.test\r\nBcc: c@d.test"}, 422), ({**YAHOO, "password": " "}, 422), ({**YAHOO, "password": "é"}, 422),
    ({**YAHOO, "password": "x" * 257}, 422), ({**YAHOO, "provider": "gmail"}, 422)])
def test_bad_details_never_reach_a_mail_server(world: World, body: dict[str, object], expected: int) -> None:
    status, reply = world.call("/password", body)
    assert status == expected and world.checked == [] and reply == {"detail": "Invalid draft input"}


@pytest.mark.parametrize(("failure", "expected", "words"), [
    (SignInRefused("sign-in refused"), 422, "didn't accept"), (Unreachable("private address"), 502, "couldn't connect")])
def test_a_failed_sign_in_stores_nothing(
    world: World, caplog: pytest.LogCaptureFixture, failure: Exception, expected: int, words: str,
) -> None:
    caplog.set_level(logging.DEBUG)
    world.refuse = failure
    status, reply = world.call("/password", OTHER)
    assert status == expected and words in reply["detail"] and "private" not in reply["detail"]
    assert world.tables.boxes == {} and "p@ss word" not in caplog.text and "me@studio.example" not in caplog.text


def test_an_hour_allows_ten_tries_even_when_they_fail(world: World) -> None:
    world.refuse = SignInRefused("no")
    assert [world.call("/password", YAHOO)[0] for _ in range(11)] == [422] * 10 + [429]
    assert len(world.checked) == 10


def begin(world: World, provider: str = "gmail") -> dict[str, list[str]]:
    status, reply = world.call(f"/{provider}/authorize", {})
    assert status == 200
    return parse_qs(urlsplit(reply["authorization_url"]).query)


def test_signing_in_with_google_stores_send_only_access(world: World) -> None:
    asked = begin(world)
    assert asked["scope"] == [" ".join(GMAIL_SCOPES)] and asked["redirect_uri"] == ["https://vayad.example/api/v1/mail/oauth/gmail/callback"]
    status, box = world.call("/gmail/complete", {"code": "one-code", "state": asked["state"][0]})
    assert status == 200 and box["provider"] == "gmail" and box["address"] == "owner@example.test"
    access = world.access()
    assert isinstance(access, OAuthAccess) and access.refresh == "fresh-refresh" and access.scopes == sorted(GMAIL_SCOPES)
    assert "fresh" not in json.dumps(box) and len(world.exchanges) == 1


def test_a_sign_in_is_finished_once_and_only_by_its_own_provider(world: World) -> None:
    state = begin(world)["state"][0]
    assert world.call("/outlook/complete", {"code": "c", "state": state})[0] == 409
    assert world.call("/gmail/complete", {"code": "c", "state": "A" * 43})[0] == 409
    assert world.exchanges == []
    assert world.call("/gmail/complete", {"code": "c", "state": state})[0] == 200
    assert world.call("/gmail/complete", {"code": "c", "state": state})[0] == 409


def test_wider_access_than_sending_is_refused(world: World) -> None:
    world.tokens["scope"] = " ".join([*GMAIL_SCOPES, "https://mail.google.com/"])
    assert world.call("/gmail/complete", {"code": "c", "state": begin(world)["state"][0]})[0] == 502
    assert world.tables.boxes == {}


def test_disconnecting_deletes_the_access(world: World) -> None:
    box = world.call("/password", YAHOO)[1]
    assert world.call(f"/{box['id']}/disconnect", {}) == (200, {"providers": world.call("")[1]["providers"], "items": []})
    assert world.tables.boxes == {} and world.call(f"/{box['id']}/disconnect", {})[0] == 200


def test_without_premium_a_person_can_still_see_and_disconnect(world: World) -> None:
    box = world.call("/password", YAHOO)[1]
    world.user = person(premium=False)
    assert world.call("/password", YAHOO)[0] == world.call("/gmail/authorize", {})[0] == 403
    assert world.call("/gmail/complete", {"code": "c", "state": "A" * 43})[0] == 403
    assert world.call("")[1]["items"] == [box] and world.call(f"/{box['id']}/disconnect", {})[0] == 200


def test_only_a_signed_in_person_in_their_own_workspace(world: World) -> None:
    for user, expected in ((None, 401), (person(workspace=SUBJECT), 403), (person(session_id=None), 403), (person(assurance=None), 403)):
        world.user = user
        assert world.call("")[0] == world.call("/password", YAHOO)[0] == expected
    assert world.tables.calls == []


def test_the_eleventh_mailbox_says_what_to_do(world: World) -> None:
    for n in range(10):
        world.tables.attempts = 0
        world.call("/password", {**YAHOO, "address": f"box{n}@yahoo.com"})
    world.tables.attempts = 0
    status, reply = world.call("/password", YAHOO)
    assert status == 409 and "Disconnect one" in reply["detail"]


@pytest.mark.parametrize(("failure", "expected"), [
    (psycopg.errors.InsufficientPrivilege("x"), 403), (psycopg.OperationalError("secret host"), 503), (OSError("secret host"), 503)])
def test_storage_failures_are_plain(world: World, failure: Exception, expected: int) -> None:
    world.tables.failure = failure
    status, reply = world.call("")
    assert status == expected and "secret" not in str(reply)


def test_it_stays_off_until_every_setting_is_right(world: World, monkeypatch: pytest.MonkeyPatch) -> None:
    assert [p["id"] for p in world.call("")[1]["providers"] if p["available"]] == ["gmail", "outlook", "yahoo", "icloud", "other"]
    monkeypatch.delenv("VAYAD_GMAIL_CLIENT_ID")
    assert [p["id"] for p in world.call("")[1]["providers"] if not p["available"]] == ["gmail"]
    assert world.call("/gmail/authorize", {})[0] == 503
    for name, wrong in (("VAYAD_MAILBOXES_ENABLED", "0"), ("VAYAD_MAIL_STATE_KEY", "short"), ("VAYAD_MAIL_CREDENTIAL_KEYS", ""),
                        ("VAYAD_PUBLIC_ORIGIN", "http://vayad.example"), ("VAYAD_MAILBOX_DATABASE_URL", "")):
        with monkeypatch.context() as patch:
            patch.setenv(name, wrong)
            status, reply = world.call("")
            assert status == 200 and reply["items"] == [] and not any(p["available"] for p in reply["providers"]), name
            assert world.call("/password", YAHOO)[0] == 503
    assert world.checked == []


def test_the_database_login_is_checked(world: World, monkeypatch: pytest.MonkeyPatch) -> None:
    class Elevated(Tables):
        def execute(self, sql: str, params: tuple[Any, ...] = ()) -> Any:
            answer = super().execute(sql, params)
            answer.fetchone = lambda: (False,)
            return answer
    monkeypatch.setattr(psycopg, "connect", Elevated().connect)
    assert world.call("")[0] == 503
