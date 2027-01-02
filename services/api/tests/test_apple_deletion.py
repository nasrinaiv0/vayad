"""Confirming with Apple for an account deletion: fail closed, seal, bind and erase."""
from __future__ import annotations

import base64
from contextlib import nullcontext
from unittest.mock import Mock, call
from urllib.parse import parse_qsl, urlsplit
from uuid import UUID

import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import Encoding, NoEncryption, PrivateFormat
from fastapi.testclient import TestClient
from psycopg import OperationalError
from psycopg.errors import InsufficientPrivilege
from starlette.datastructures import State

from services.api import apple_deletion, auth
from services.api.apple_deletion import apple_deletion_setup, disconnect_for_request
from services.api.apple_revocation import (
    REVOKE_URL,
    AppleAuthorization,
    AppleRevocationError,
)
from services.api.main import app
from services.api.provider_http import ProviderTransportError
from services.api.tests.test_domain_security import WORKSPACE_ID, _keys, token

PATH = "/api/v1/account/deletion/apple"
REQUEST = UUID("a3000000-0000-4000-8000-000000000001")
OTHER = UUID("a3000000-0000-4000-8000-000000000002")
BODY = {"request_id": str(REQUEST), "code": "c0de.value"}
PEM = ec.generate_private_key(ec.SECP256R1()).private_bytes(
    Encoding.PEM, PrivateFormat.PKCS8, NoEncryption()).decode()


@pytest.fixture
def configured(monkeypatch: pytest.MonkeyPatch) -> None:
    for name, value in {
        "VAYAD_APPLE_TEAM_ID": "DEF123GHIJ", "VAYAD_APPLE_KEY_ID": "ABC123DEFG",
        "VAYAD_APPLE_PRIVATE_KEY": PEM.replace("\n", "\\n"),
        "VAYAD_APPLE_GRANT_KEY": base64.urlsafe_b64encode(b"k" * 32).decode(),
        "VAYAD_COMPLETE_DRAFTS_ENABLED": "1", "VAYAD_PUBLIC_ORIGIN": "https://vayad.example",
        "VAYAD_DRAFT_DATABASE_URL": "postgresql://vayad_draft_login@db.example/vayad",
    }.items():
        monkeypatch.setenv(name, value)


@pytest.fixture
def api(configured: None, monkeypatch: pytest.MonkeyPatch) -> tuple[TestClient, dict[str, str], Mock, Mock]:
    private, config = _keys()
    resolver = Mock(spec=auth.MembershipResolver)
    # Someone on the free plan can delete their account too.
    resolver.resolve.return_value = auth.Membership("owner", False)
    monkeypatch.setattr(app, "state", State({"jwt_config": config, "membership_resolver": resolver}))
    db = Mock()
    db.execute.return_value.fetchone.return_value = (True,)
    monkeypatch.setattr(apple_deletion, "draft_database", Mock(return_value=nullcontext(db)))
    exchange = Mock(return_value=AppleAuthorization("001.owner", "r1.secret"))
    monkeypatch.setattr(apple_deletion, "exchange_code", exchange)
    return TestClient(app, base_url="https://localhost"), {
        "Authorization": "Bearer " + token(private), "X-Vayad-Workspace": "personal"}, db, exchange


def test_a_confirmed_code_is_stored_sealed_for_that_request_only(
    api: tuple[TestClient, dict[str, str], Mock, Mock],
) -> None:
    client, headers, db, _ = api
    answer = client.post(PATH, json=BODY, headers=headers)
    assert (answer.status_code, answer.json()) == (200, {"status": "confirmed"})
    request, subject, envelope = db.execute.call_args.args[1][3:]
    assert (request, subject) == (REQUEST, "001.owner") and b"r1.secret" not in envelope
    setup = apple_deletion_setup()
    assert setup is not None and setup.open(REQUEST, envelope) == ("app", "r1.secret")
    for bad_request, bad in ((OTHER, envelope), (REQUEST, envelope[:-1] + b"\x00\x00"), (REQUEST, b"\x02" + envelope[1:]),
                             (REQUEST, b"\x03" + envelope[1:]), (REQUEST, b"\x01"), (REQUEST, b"")):
        with pytest.raises(AppleRevocationError):
            setup.open(bad_request, bad)


def test_identity_and_input_are_checked_before_apple_is_called(
    api: tuple[TestClient, dict[str, str], Mock, Mock],
) -> None:
    client, headers, db, exchange = api
    assert client.post(PATH, json=BODY).status_code == 401
    assert client.post(PATH, json=BODY, headers=headers | {"X-Vayad-Workspace": WORKSPACE_ID}).status_code == 403
    for changes in ({"code": ""}, {"code": "a b"}, {"code": "x" * 2049}, {"request_id": "1"}, {"subject": "001.owner"},
                    {"client": "com.nasrinai.vayad.web"}):
        assert client.post(PATH, json=BODY | changes, headers=headers).status_code == 422
    exchange.assert_not_called()
    db.execute.assert_not_called()


@pytest.mark.parametrize(("name", "value"), [
    ("VAYAD_APPLE_TEAM_ID", ""), ("VAYAD_APPLE_KEY_ID", "x"), ("VAYAD_APPLE_PRIVATE_KEY", "nonsense"),
    ("VAYAD_APPLE_GRANT_KEY", ""), ("VAYAD_APPLE_GRANT_KEY", "c2hvcnQ"), ("VAYAD_APPLE_GRANT_KEY", "é"),
    ("VAYAD_COMPLETE_DRAFTS_ENABLED", "0"),
])
def test_incomplete_settings_never_reach_apple(
    api: tuple[TestClient, dict[str, str], Mock, Mock], monkeypatch: pytest.MonkeyPatch, name: str, value: str,
) -> None:
    client, headers, db, exchange = api
    monkeypatch.setenv(name, value)
    assert client.post(PATH, json=BODY, headers=headers).status_code == 503
    exchange.assert_not_called()
    db.execute.assert_not_called()


def test_failures_are_reported_without_secrets(api: tuple[TestClient, dict[str, str], Mock, Mock]) -> None:
    client, headers, db, exchange = api
    for error in (AppleRevocationError("r1.secret"), ProviderTransportError("r1.secret")):
        exchange.side_effect = error
        answer = client.post(PATH, json=BODY, headers=headers)
        assert answer.status_code == 502 and "secret" not in answer.text
    db.execute.assert_not_called()
    exchange.side_effect = None
    db.execute.return_value.fetchone.return_value = (False,)
    assert client.post(PATH, json=BODY, headers=headers).status_code == 409
    for failure, status in ((InsufficientPrivilege("x"), 403), (OperationalError("r1.secret"), 503)):
        db.execute.side_effect = failure
        answer = client.post(PATH, json=BODY, headers=headers)
        assert answer.status_code == status and "secret" not in answer.text


def test_the_stored_token_is_erased_only_after_apple_confirms(configured: None) -> None:
    setup = apple_deletion_setup()
    assert setup is not None
    db, apple = Mock(), Mock()
    db.execute.return_value.fetchone.side_effect = [(setup.seal(REQUEST, "app", "r1.secret"),), (True,)] * 2
    apple.post.return_value = (500, {}, b"")
    with pytest.raises(AppleRevocationError):
        disconnect_for_request(db, REQUEST, setup=setup, apple=apple)
    read = call("select vayad_private.read_apple_deletion_grant(%s)", (REQUEST,))
    assert db.execute.call_args_list == [read]

    db.reset_mock()
    db.execute.return_value.fetchone.side_effect = [(setup.seal(REQUEST, "app", "r1.secret"),), (True,)]
    apple.post.return_value = (200, {}, b"")
    assert disconnect_for_request(db, REQUEST, setup=setup, apple=apple)
    assert apple.post.call_args.args == (REVOKE_URL,) and b"token=r1.secret" in apple.post.call_args.kwargs["body"]
    assert db.execute.call_args_list == [read, call("select vayad_private.forget_apple_deletion_grant(%s)", (REQUEST,))]


def test_nothing_stored_means_apple_is_not_called(configured: None) -> None:
    setup, db, apple = apple_deletion_setup(), Mock(), Mock()
    assert setup is not None
    db.execute.return_value.fetchone.return_value = (None,)
    assert not disconnect_for_request(db, REQUEST, setup=setup, apple=apple)
    apple.post.assert_not_called()


def test_a_browser_confirms_with_the_web_sign_in_and_is_revoked_there(api: tuple[TestClient, dict[str, str], Mock, Mock]) -> None:
    client, headers, db, exchange = api
    start = client.get(PATH, headers=headers)
    assert start.status_code == 200
    address = urlsplit(start.json()["url"])
    assert f"{address.scheme}://{address.netloc}{address.path}" == "https://appleid.apple.com/auth/authorize"
    back = "https://vayad.example/api/v1/account/deletion/apple/callback"
    # Asking for a name or an email would make Apple post the answer. Neither is needed here.
    assert dict(parse_qsl(address.query)) == {"client_id": "com.nasrinai.vayad.web", "redirect_uri": back,
                                              "response_type": "code", "response_mode": "query"}

    assert client.post(PATH, json=BODY | {"client": "web"}, headers=headers).status_code == 200
    assert exchange.call_args.kwargs["key"].client == "com.nasrinai.vayad.web"
    assert exchange.call_args.kwargs["redirect_uri"] == back
    envelope = db.execute.call_args.args[1][5]
    setup, apple = apple_deletion_setup(), Mock()
    assert setup is not None
    db.execute.return_value.fetchone.side_effect = [(envelope,), (True,)]
    apple.post.return_value = (200, {}, b"")
    assert disconnect_for_request(db, REQUEST, setup=setup, apple=apple)
    assert b"client_id=com.nasrinai.vayad.web&" in apple.post.call_args.kwargs["body"]


def test_the_iphone_app_keeps_its_own_sign_in(api: tuple[TestClient, dict[str, str], Mock, Mock]) -> None:
    client, headers, _, exchange = api
    assert client.post(PATH, json=BODY, headers=headers).status_code == 200
    assert exchange.call_args.kwargs["key"].client == "com.nasrinai.vayad"
    assert exchange.call_args.kwargs["redirect_uri"] is None


@pytest.mark.parametrize("origin", ["", "http://vayad.example", "https://vayad.example/other", "https://vayad.example?x"])
def test_the_web_is_unavailable_without_its_own_address(
    api: tuple[TestClient, dict[str, str], Mock, Mock], monkeypatch: pytest.MonkeyPatch, origin: str,
) -> None:
    client, headers, _, exchange = api
    monkeypatch.setenv("VAYAD_PUBLIC_ORIGIN", origin)
    assert client.get(PATH, headers=headers).status_code == 503
    assert client.post(PATH, json=BODY | {"client": "web"}, headers=headers).status_code == 503
    exchange.assert_not_called()
    assert client.post(PATH, json=BODY, headers=headers).status_code == 200


def test_starting_needs_the_owner(api: tuple[TestClient, dict[str, str], Mock, Mock]) -> None:
    assert api[0].get(PATH).status_code == 401


@pytest.mark.parametrize(("query", "result"), [
    ({"code": "c0de.value", "state": "s" * 43}, {"apple_code": "c0de.value", "apple_state": "s" * 43}),
    ({"error": "user_cancelled_authorize", "state": "s" * 43}, {"apple_result": "denied"}),
    ({"error": "<script>"}, {"apple_result": "failed"}),
    ({"code": "a b", "state": "s" * 43}, {"apple_result": "failed"}),
    ({"code": "c0de.value", "state": "short"}, {"apple_result": "failed"}),
    ({}, {"apple_result": "failed"}),
])
def test_apples_answer_returns_to_the_deletion_page_only(query: dict[str, str], result: dict[str, str]) -> None:
    answer = TestClient(app, base_url="https://localhost").get(PATH + "/callback", params=query, follow_redirects=False)
    assert answer.status_code == 303 and answer.headers["cache-control"] == "no-store"
    address = urlsplit(answer.headers["location"])
    assert (address.scheme, address.netloc, address.path, address.fragment) == ("", "", "/", "settings/delete")
    assert dict(parse_qsl(address.query)) == result


def test_suspended_person_can_only_complete_apple_disconnect(
    api: tuple[TestClient, dict[str, str], Mock, Mock], monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, headers, db, _ = api
    resolver = auth.SupabaseMembershipResolver("project.example", "fixture")
    monkeypatch.setattr(app.state, "membership_resolver", resolver)
    lookup = Mock(return_value=(200, ["deleting", False]))
    monkeypatch.setattr(auth.SupabaseMembershipResolver, "_lookup", lookup)
    for path in ("/api/v1/capabilities", "/api/v1/personal/summary", PATH + "/callback"):
        reply = client.get(path, headers=headers)
        assert reply.status_code == 423
    assert lookup.call_count == 3
    assert client.get(PATH, headers=headers).status_code == 200
    assert client.post(PATH, json=BODY, headers=headers).status_code == 200
    db.execute.assert_called_once()
    assert client.get(PATH, headers=headers | {"X-Vayad-Workspace": WORKSPACE_ID}).status_code == 503
    lookup.return_value = (200, ["deleting", 0])
    assert client.get(PATH, headers=headers).status_code == 503


def test_invalid_characters_in_apple_grant_key_disable_setup(configured: None, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("VAYAD_APPLE_GRANT_KEY", "!!!!" + base64.urlsafe_b64encode(b"k" * 32).decode())
    assert apple_deletion_setup() is None
