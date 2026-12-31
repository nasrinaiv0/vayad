import base64
import json
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from unittest.mock import MagicMock
from urllib.parse import parse_qs, urlsplit
from uuid import UUID

import psycopg
import pytest
from fastapi.testclient import TestClient

from services.api import auth, mail_connections
from services.api.mail import GMAIL_SCOPES, OUTLOOK_SCOPES, OAuthProviderConfig
from services.api.mail_identity import connected_mailbox
from services.api.mail_oauth import PROVIDERS
from services.api.mail_tokens import TokenExchangeError
from services.api.main import app

WORKSPACE = UUID(int=301)
MANAGER = auth.VerifiedPrincipal(
    subject=str(UUID(int=302)), workspace=str(WORKSPACE), premium=True, role="owner",
    session_id=str(UUID(int=303)), assurance="aal1",
)
ORIGIN = "https://vayad.example"
NOW = datetime(2026, 12, 13, 8, 0, tzinfo=UTC)
GMAIL = OAuthProviderConfig("gmail", *PROVIDERS["gmail"][:2], GMAIL_SCOPES, "fixture-client", ORIGIN + "/cb")
OUTLOOK = OAuthProviderConfig("outlook", *PROVIDERS["outlook"][:2], OUTLOOK_SCOPES, "fixture-client", ORIGIN + "/cb")


def key() -> str:
    return base64.urlsafe_b64encode(bytes(range(32))).decode().rstrip("=")


def configure(monkeypatch: pytest.MonkeyPatch, *, gmail: bool = True, outlook: bool = False) -> None:
    monkeypatch.setenv("VAYAD_MAIL_DATABASE_URL", "postgresql://vayad_mail_oauth_login@db.fixture.example/fixtures")
    monkeypatch.setenv("VAYAD_PUBLIC_ORIGIN", ORIGIN)
    monkeypatch.setenv("VAYAD_MAIL_STATE_KEY", key())
    monkeypatch.setenv("VAYAD_MAIL_CREDENTIAL_KEYS", "1:" + key())
    monkeypatch.setenv("VAYAD_MAIL_CREDENTIAL_ACTIVE_KEY", "1")
    for name, enabled in (("GMAIL", gmail), ("OUTLOOK", outlook)):
        if enabled:
            monkeypatch.setenv(f"VAYAD_{name}_CLIENT_ID", f"fixture-{name.lower()}.apps.example")
            monkeypatch.setenv(f"VAYAD_{name}_CLIENT_SECRET", "fixture-secret")
        else:
            monkeypatch.delenv(f"VAYAD_{name}_CLIENT_ID", raising=False)
            monkeypatch.delenv(f"VAYAD_{name}_CLIENT_SECRET", raising=False)


def client(workspace: str = str(WORKSPACE)) -> TestClient:
    return TestClient(app, base_url="https://localhost", headers={
        "Authorization": "Bearer synthetic", "X-Vayad-Workspace": workspace,
    })


def id_token(**claims: object) -> str:
    body = {"iss": "https://accounts.google.com", "aud": "fixture-client", "exp": int((NOW + timedelta(hours=1)).timestamp()),
            "email": "Owner@Example.test", "email_verified": True, **claims}
    encoded = base64.urlsafe_b64encode(json.dumps(body).encode()).decode().rstrip("=")
    return "eyJhbGciOiJSUzI1NiJ9." + encoded + ".signature"


def test_setup_is_off_until_every_shared_secret_is_valid(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in ("VAYAD_MAIL_DATABASE_URL", "VAYAD_GMAIL_CLIENT_ID", "VAYAD_OUTLOOK_CLIENT_ID"):
        monkeypatch.delenv(name, raising=False)
    assert mail_connections.mail_setup() is None
    configure(monkeypatch)
    setup = mail_connections.mail_setup()
    assert setup is not None and set(setup.clients) == {"gmail"}
    assert setup.clients["gmail"][0].redirect_uri == ORIGIN + "/api/v1/mail/oauth/gmail/callback"
    assert "fixture-secret" not in repr(setup)
    for name, bad in (("VAYAD_PUBLIC_ORIGIN", "http://vayad.example"), ("VAYAD_MAIL_STATE_KEY", "short"),
                      ("VAYAD_MAIL_CREDENTIAL_ACTIVE_KEY", "2"), ("VAYAD_MAIL_CREDENTIAL_KEYS", "1:short"),
                      ("VAYAD_MAIL_DATABASE_URL", "postgresql://postgres@db.fixture.example/fixtures")):
        configure(monkeypatch)
        monkeypatch.setenv(name, bad)
        assert mail_connections.mail_setup() is None, name


def test_settings_report_each_provider_honestly(monkeypatch: pytest.MonkeyPatch) -> None:
    configure(monkeypatch, gmail=True, outlook=False)
    status = client().get("/api/v1/settings/status").json()
    available = {p["id"]: p["connection_available"] for p in status["providers"]}
    # Identity verification is off in the unit environment, so nothing is offered as connectable.
    assert available == {"gmail": False, "outlook": False, "paymongo": False, "maya": False}
    assert status["capabilities"]["email_live"] is False
    original = app.state.jwt_config, app.state.membership_resolver
    try:
        app.state.jwt_config = object()
        # A JWT verifier alone cannot authorize a workspace.
        app.state.membership_resolver = None
        status = client().get("/api/v1/settings/status").json()
        assert not status["capabilities"]["mail_connections_configured"]
        assert not any(p["connection_available"] for p in status["providers"])
        app.state.membership_resolver = object()
        status = client().get("/api/v1/settings/status").json()
        assert status["capabilities"]["mail_connections_configured"]
    finally:
        app.state.jwt_config, app.state.membership_resolver = original
    assert {p["id"]: p["connection_available"] for p in status["providers"]}["gmail"] is True
    assert {p["id"]: p["connection_available"] for p in status["providers"]}["outlook"] is False


def test_only_business_workspace_managers_reach_mailboxes(monkeypatch: pytest.MonkeyPatch) -> None:
    configure(monkeypatch)
    connect = MagicMock()
    monkeypatch.setattr(psycopg, "connect", connect)
    monkeypatch.setattr(auth, "verify", lambda *_: None)
    assert client().get("/api/v1/mail/connections").status_code == 401
    monkeypatch.setattr(auth, "verify", lambda *_: replace(MANAGER, role="viewer"))
    assert client().get("/api/v1/mail/connections").status_code == 403
    assert client().post("/api/v1/mail/connections/gmail/authorize", json={}).status_code == 403
    monkeypatch.setattr(auth, "verify", lambda *_: replace(MANAGER, workspace="personal:" + MANAGER.subject))
    assert client("personal:" + MANAGER.subject).get("/api/v1/mail/connections").status_code == 403
    connect.assert_not_called()


def test_unconfigured_providers_never_open_storage(monkeypatch: pytest.MonkeyPatch) -> None:
    configure(monkeypatch, gmail=True, outlook=False)
    monkeypatch.setattr(auth, "verify", lambda *_: MANAGER)
    connect = MagicMock()
    monkeypatch.setattr(psycopg, "connect", connect)
    assert client().post("/api/v1/mail/connections/outlook/authorize", json={}).status_code == 503
    assert client().post("/api/v1/mail/connections/yahoo/authorize", json={}).status_code == 422
    monkeypatch.delenv("VAYAD_MAIL_DATABASE_URL")
    listed = client().get("/api/v1/mail/connections")
    assert listed.status_code == 200
    assert listed.json() == {"providers": [{"id": "gmail", "available": False}, {"id": "outlook", "available": False}],
                             "items": []}
    connect.assert_not_called()


def test_storage_requires_the_dedicated_mail_login(monkeypatch: pytest.MonkeyPatch) -> None:
    configure(monkeypatch)
    monkeypatch.setattr(auth, "verify", lambda *_: MANAGER)
    connect = MagicMock()
    db = connect.return_value.__enter__.return_value
    db.execute.return_value.fetchone.return_value = (False,)
    monkeypatch.setattr(psycopg, "connect", connect)
    assert client().get("/api/v1/mail/connections").status_code == 503
    assert connect.call_args.kwargs["sslmode"] == "verify-full"
    assert connect.call_args.kwargs["autocommit"] is True
    assert not any("set role" in str(call.args[0]) for call in db.execute.call_args_list)


def test_list_returns_private_mailboxes_for_the_verified_workspace(monkeypatch: pytest.MonkeyPatch) -> None:
    configure(monkeypatch)
    monkeypatch.setattr(auth, "verify", lambda *_: MANAGER)
    connect = MagicMock()
    db = connect.return_value.__enter__.return_value
    row = {"id": str(UUID(int=9)), "provider": "gmail", "sender": "owner@example.test", "status": "connected",
           "ready": True, "connected_at": "2026-12-13T08:00:00+00:00"}
    db.execute.return_value.fetchone.side_effect = [(True,), ([row],)]
    monkeypatch.setattr(psycopg, "connect", connect)
    response = client().get("/api/v1/mail/connections")
    assert response.status_code == 200, response.text
    assert response.json()["items"][0]["sender"] == "owner@example.test"
    assert response.json()["providers"][0] == {"id": "gmail", "available": True}
    list_call = db.execute.call_args_list[-1]
    assert list_call.args[1] == (WORKSPACE, UUID(MANAGER.subject), UUID(MANAGER.session_id or ""), "aal1")


def test_callback_only_forwards_the_answer_to_the_app() -> None:
    plain = TestClient(app, base_url="https://localhost", follow_redirects=False)
    state = "s" * 43
    response = plain.get("/api/v1/mail/oauth/gmail/callback", params={"code": "4/0Abc-def", "state": state})
    assert response.status_code == 303
    assert response.headers["cache-control"] == "no-store"
    location = urlsplit(response.headers["location"])
    assert location.path == "/" and location.fragment == "settings/email-gmail"
    assert parse_qs(location.query) == {"mail_provider": ["gmail"], "mail_code": ["4/0Abc-def"], "mail_state": [state]}
    denied = plain.get("/api/v1/mail/oauth/outlook/callback", params={"error": "access_denied"})
    assert parse_qs(urlsplit(denied.headers["location"]).query)["mail_result"] == ["denied"]
    forged = plain.get("/api/v1/mail/oauth/gmail/callback", params={"code": "x", "state": "<script>"})
    assert "mail_code" not in forged.headers["location"]
    assert plain.get("/api/v1/mail/oauth/yahoo/callback").status_code == 422


def test_mailbox_identity_requires_matching_verified_claims() -> None:
    assert connected_mailbox(GMAIL, id_token(), now=NOW) == "owner@example.test"
    for bad in (id_token(email_verified=False), id_token(aud="someone-else"), id_token(iss="https://evil.example"),
                id_token(exp=int((NOW - timedelta(seconds=1)).timestamp())), id_token(email="not-an-address"),
                "a.b", None, "x." + "y" * 9000 + ".z"):
        with pytest.raises(TokenExchangeError):
            connected_mailbox(GMAIL, bad, now=NOW)
    tenant = "https://login.microsoftonline.com/9188040d-6c67-4c5b-b112-36a304b66dad/v2.0"
    assert connected_mailbox(OUTLOOK, id_token(iss=tenant, email=None, email_verified=None,
                                               preferred_username="Sam@Outlook.example"), now=NOW) == "sam@outlook.example"
    with pytest.raises(TokenExchangeError):
        connected_mailbox(OUTLOOK, id_token(iss="https://accounts.google.com"), now=NOW)


@pytest.mark.parametrize("bad_claims", [
    {"aud": ["fixture-client", "untrusted"]}, {"azp": "other-client"},
    {"azp": None}, {"aud": ["fixture-client", "fixture-client"]},
    {"iss": "https://login.microsoftonline.com/" + "-" * 36 + "/v2.0"},
    {"iss": "https://login.microsoftonline.com/9188040d-6c67-4c5b-b112-36a304b66dad/v2.0",
     "tid": "ac80b48e-7782-46f1-ac80-b48e778246f1"},
])
def test_untrusted_oidc_audience_and_issuer(bad_claims: dict[str, object]) -> None:
    cfg = OUTLOOK if "iss" in bad_claims else GMAIL
    with pytest.raises(TokenExchangeError):
        connected_mailbox(cfg, id_token(**bad_claims), now=NOW)


def test_reject_ambiguous_identity_claims() -> None:
    left, encoded, right = id_token().split(".")
    raw = base64.urlsafe_b64decode(encoded + "==")
    duplicate = base64.urlsafe_b64encode(b'{"email_verified":false,' + raw[1:]).decode().rstrip("=")
    for token in (f"{left}.{duplicate}.{right}", f"{left}.{encoded}.", f".{encoded}.{right}"):
        with pytest.raises(TokenExchangeError):
            connected_mailbox(GMAIL, token, now=NOW)
    assert connected_mailbox(
        GMAIL, id_token(aud=["fixture-client"], azp="fixture-client"), now=NOW,
    ) == "owner@example.test"


@pytest.mark.parametrize(("entries", "active"), [
    ("1:{k},01:{k}", "1"),
    ("1:{k},2:short", "1"),
    ("1:{k},65536:{k}", "1"),
    ("1:{k},0:{k}", "1"),
    ("1:!!!!{k}", "1"),
    ("²:{k}", "1"),
    ("1:{k}", "²"),
    pytest.param("1:{k}", "1" * 5000, id="oversized-version"),
])
def test_invalid_mail_key_configuration_disables_connection_without_raising(
    monkeypatch: pytest.MonkeyPatch, entries: str, active: str,
) -> None:
    configure(monkeypatch)
    monkeypatch.setenv("VAYAD_MAIL_CREDENTIAL_KEYS", entries.format(k=key()))
    monkeypatch.setenv("VAYAD_MAIL_CREDENTIAL_ACTIVE_KEY", active)
    assert mail_connections.mail_setup() is None


def test_mail_key_rotation_keeps_previous_versions_readable(monkeypatch: pytest.MonkeyPatch) -> None:
    configure(monkeypatch)
    newer = base64.urlsafe_b64encode(b"\xff" * 32).decode()
    monkeypatch.setenv("VAYAD_MAIL_CREDENTIAL_KEYS", f"1:{key()}, 65535:{newer}")
    monkeypatch.setenv("VAYAD_MAIL_CREDENTIAL_ACTIVE_KEY", "65535")
    setup = mail_connections.mail_setup()
    assert setup is not None
    assert setup.keys.active == 65535
    assert setup.keys.keys == {1: bytes(range(32)), 65535: b"\xff" * 32}
