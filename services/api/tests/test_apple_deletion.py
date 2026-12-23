"""Confirming with Apple for an account deletion: fail closed, seal, bind and erase."""
from __future__ import annotations

import base64
from contextlib import nullcontext
from unittest.mock import Mock, call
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
        "VAYAD_COMPLETE_DRAFTS_ENABLED": "1",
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
    assert setup is not None and setup.open(REQUEST, envelope) == "r1.secret"
    for bad_request, bad in ((OTHER, envelope), (REQUEST, envelope[:-1] + b"\x00\x00"), (REQUEST, b"\x02" + envelope[1:]),
                             (REQUEST, b"\x01")):
        with pytest.raises(AppleRevocationError):
            setup.open(bad_request, bad)


def test_identity_and_input_are_checked_before_apple_is_called(
    api: tuple[TestClient, dict[str, str], Mock, Mock],
) -> None:
    client, headers, db, exchange = api
    assert client.post(PATH, json=BODY).status_code == 401
    assert client.post(PATH, json=BODY, headers=headers | {"X-Vayad-Workspace": WORKSPACE_ID}).status_code == 403
    for changes in ({"code": ""}, {"code": "a b"}, {"code": "x" * 2049}, {"request_id": "1"}, {"subject": "001.owner"}):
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
    db.execute.return_value.fetchone.side_effect = [(setup.seal(REQUEST, "r1.secret"),), (True,)] * 2
    apple.post.return_value = (500, {}, b"")
    with pytest.raises(AppleRevocationError):
        disconnect_for_request(db, REQUEST, setup=setup, apple=apple)
    read = call("select vayad_private.read_apple_deletion_grant(%s)", (REQUEST,))
    assert db.execute.call_args_list == [read]

    db.reset_mock()
    db.execute.return_value.fetchone.side_effect = [(setup.seal(REQUEST, "r1.secret"),), (True,)]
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
