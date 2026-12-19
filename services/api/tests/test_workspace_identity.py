import json
from unittest.mock import MagicMock

import pytest
from fastapi.testclient import TestClient
from starlette.datastructures import State

from services.api import auth
from services.api.main import app
from services.api.tests.test_domain_security import USER_ID, WORKSPACE_ID, _keys, token

PUBLISHABLE_KEY = "sb_publishable_synthetic_test_data"


def test_resolver_uses_verified_token_and_namespaces_personal_workspaces(
        monkeypatch: pytest.MonkeyPatch) -> None:
    private, config = _keys()
    connect = MagicMock()
    monkeypatch.setattr(auth, "HTTPSConnection", connect)
    monkeypatch.setenv("VAYAD_SUPABASE_PUBLISHABLE_KEY", PUBLISHABLE_KEY)
    resolver = auth.SupabaseMembershipResolver.from_env(config)
    connection = connect.return_value
    reply = connection.getresponse.return_value.__enter__.return_value
    reply.status = 200
    reply.headers.get_content_type.return_value = "application/json"
    reply.read.side_effect = [b'["viewer",false]', b'["owner",false]', b"null"]
    access = token(private, workspace_id="spoofed", app_metadata={"premium": True})

    business = auth.verify(access, WORKSPACE_ID.upper(), config, resolver)
    assert business is not None
    assert (business.subject, business.workspace, business.role, business.premium) == (
        USER_ID, WORKSPACE_ID, "viewer", False,
    )
    connect.assert_called_once_with("fixture.supabase.co", timeout=3)
    (method, path), request = connection.request.call_args
    assert (method, path) == ("POST", "/rest/v1/rpc/verify_workspace_access")
    assert request["headers"]["Authorization"] == f"Bearer {access}"
    assert request["headers"]["apikey"] == PUBLISHABLE_KEY
    assert json.loads(request["body"]) == {"requested_workspace": WORKSPACE_ID}
    connection.close.assert_called_once()

    personal = auth.verify(access, "personal", config, resolver)
    assert personal is not None and personal.workspace == f"personal:{USER_ID}"
    assert personal.role == "owner" and personal.premium is False
    assert auth.verify(access, WORKSPACE_ID, config, resolver) is None


def test_invalid_credentials_do_not_contact_supabase(monkeypatch: pytest.MonkeyPatch) -> None:
    private, config = _keys()
    connect = MagicMock()
    monkeypatch.setattr(auth, "HTTPSConnection", connect)
    monkeypatch.setenv("VAYAD_SUPABASE_PUBLISHABLE_KEY", PUBLISHABLE_KEY)
    resolver = auth.SupabaseMembershipResolver.from_env(config)
    for claims in ({"role": "service_role"}, {"sub": "someone"}, {"session_id": None},
                   {"is_anonymous": True}, {"aal": None}, {"aud": ["authenticated", "other"]},
                   {"exp": 1e1000}, {"iat": True}):
        assert auth.verify(token(private, **claims), WORKSPACE_ID, config, resolver) is None
    for workspace in ("", "../../other", f"personal:{USER_ID}", WORKSPACE_ID + ",personal"):
        assert auth.verify(token(private), workspace, config, resolver) is None
    connect.assert_not_called()


def test_supabase_failure_and_invalid_roles_deny_access(monkeypatch: pytest.MonkeyPatch) -> None:
    private, config = _keys()
    connect = MagicMock()
    monkeypatch.setattr(auth, "HTTPSConnection", connect)
    monkeypatch.setenv("VAYAD_SUPABASE_PUBLISHABLE_KEY", PUBLISHABLE_KEY)
    resolver = auth.SupabaseMembershipResolver.from_env(config)
    reply = connect.return_value.getresponse.return_value.__enter__.return_value
    reply.headers.get_content_type.return_value = "application/json"
    for status, payload in ((302, b'"owner"'), (503, b'"owner"'), (200, b'<html>'),
                            (200, b'{"role":"owner","premium":true}'),
                            (200, b'"unknown"'), (200, b' ' * 200 + b'"owner"')):
        reply.status = status
        reply.read.return_value = payload
        with pytest.raises(auth.MembershipUnavailable):
            auth.verify(token(private), WORKSPACE_ID, config, resolver)
    connect.side_effect = TimeoutError
    monkeypatch.setattr(app, "state", State({"jwt_config": config, "membership_resolver": resolver}))
    response = TestClient(app, base_url="http://localhost").get("/api/v1/templates", headers={
        "Authorization": "Bearer " + token(private), "X-Vayad-Workspace": WORKSPACE_ID,
    })
    assert response.status_code == 200
    assert all(not template["can_apply"] for template in response.json()["templates"])


def test_invalid_identity_configuration_fails_closed(monkeypatch: pytest.MonkeyPatch) -> None:
    _, config = _keys()
    monkeypatch.setenv("VAYAD_JWT_ISSUER", config.issuer)
    monkeypatch.setenv("VAYAD_JWKS_JSON", '{"keys":[true]}')
    assert auth.VerifierConfig.from_env() is None
    monkeypatch.setenv("VAYAD_SUPABASE_PUBLISHABLE_KEY", "sb_secret_synthetic_test_data")
    assert auth.SupabaseMembershipResolver.from_env(config) is None
    monkeypatch.setenv("VAYAD_SUPABASE_PUBLISHABLE_KEY", PUBLISHABLE_KEY)
    config_with_query = auth.VerifierConfig(config.issuer + "?other=1", config.audience, config.keys)
    assert auth.SupabaseMembershipResolver.from_env(config_with_query) is None


def test_browser_publishable_key_is_used_only_for_the_same_project(monkeypatch: pytest.MonkeyPatch) -> None:
    _, config = _keys()
    project = auth.SUPABASE_ISSUER.fullmatch(config.issuer)
    assert project is not None
    monkeypatch.setenv("VAYAD_SUPABASE_PUBLISHABLE_KEY", "https://example.test/not-a-key.png")
    monkeypatch.setenv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", PUBLISHABLE_KEY)
    monkeypatch.setenv("NEXT_PUBLIC_SUPABASE_URL", "https://other-project.supabase.co")
    assert auth.SupabaseMembershipResolver.from_env(config) is None
    monkeypatch.setenv("NEXT_PUBLIC_SUPABASE_URL", f"https://{project[1]}/")
    resolver = auth.SupabaseMembershipResolver.from_env(config)
    assert resolver is not None and resolver.publishable_key == PUBLISHABLE_KEY
    monkeypatch.setenv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_secret_synthetic_test_data")
    assert auth.SupabaseMembershipResolver.from_env(config) is None
