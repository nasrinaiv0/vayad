from dataclasses import replace
from unittest.mock import MagicMock
from uuid import UUID

import psycopg
import pytest
from fastapi.testclient import TestClient

from services.api import auth, group_workflow
from services.api.automation import example_rule, group_collection_rule
from services.api.main import app

PATH = "/api/v1/automation/group-collection/workflows"
WORKSPACE = UUID(int=123)
WORKFLOW = UUID(int=124)
MANAGER = auth.VerifiedPrincipal(
    subject=str(UUID(int=125)), workspace=str(WORKSPACE), premium=False, role="owner",
    session_id=str(UUID(int=126)), assurance="aal2",
)
SCOPE = {"all_folders": True, "folder_ids": [],
         "all_clients": True, "client_ids": [], "client_group_ids": []}


def client_with_claims() -> TestClient:
    return TestClient(app, base_url="http://localhost", headers={
        "Authorization": "Bearer synthetic", "X-Vayad-Workspace": str(WORKSPACE),
    })


def test_only_current_managers_can_request_durable_configuration(monkeypatch: pytest.MonkeyPatch) -> None:
    client = client_with_claims()
    monkeypatch.setattr(auth, "verify", lambda *_: None)
    assert client.get(PATH).status_code == 401
    monkeypatch.setattr(auth, "verify", lambda *_: replace(MANAGER, role="viewer"))
    assert client.get(PATH).status_code == 403
    monkeypatch.setattr(auth, "verify", lambda *_: replace(MANAGER, session_id=None))
    assert client.get(PATH).status_code == 403


def test_configuration_flags_fail_closed_in_production(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(auth, "verify", lambda *_: MANAGER)
    monkeypatch.setenv("VAYAD_GROUP_COLLECTION_SANDBOX", "1")
    monkeypatch.setenv("VAYAD_GROUP_COLLECTION_DATABASE_URL",
                       "postgresql://vayad_group_collection_login@fixture.example/fixtures")
    monkeypatch.setenv("VERCEL_ENV", "production")
    connect = MagicMock()
    monkeypatch.setattr(psycopg, "connect", connect)
    assert client_with_claims().get(PATH).status_code == 503
    connect.assert_not_called()


def test_save_uses_verified_scope_and_canonical_definition(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(auth, "verify", lambda *_: MANAGER)
    isolated = MagicMock()
    db = isolated.return_value.__enter__.return_value
    rule = group_collection_rule("Europe/Paris")
    rule_json = rule.model_dump(mode="json", by_alias=True)
    db.execute.return_value.fetchone.return_value = ({
        "id": str(WORKFLOW), "revision": 1, "active_revision": None, "status": "draft",
        "name": rule.name, "rule": rule_json, "scope": SCOPE, "connection_id": None,
    },)
    monkeypatch.setattr(group_workflow, "group_database", isolated)
    client = client_with_claims()
    body = {"expected_revision": 0, "rule": rule_json, "scope": SCOPE}
    url = f"{PATH}/{WORKFLOW}"
    assert client.put(url, json=body | {"workspace_id": str(UUID(int=999))}).status_code == 422
    assert client.put(url, json=body | {"scope": {}}).status_code == 422
    invalid = example_rule().model_dump(mode="json", by_alias=True)
    assert client.put(url, json=body | {"rule": invalid}).status_code == 422
    db.execute.assert_not_called()
    saved = client.put(url, json=body)
    assert saved.status_code == 200
    assert saved.json()["status"] == "draft" and saved.json()["active_revision"] is None
    arguments = db.execute.call_args_list[0].args[1]
    assert arguments[:6] == (WORKSPACE, UUID(MANAGER.subject), UUID(str(MANAGER.session_id)), "aal2",
                            WORKFLOW, 0)
    assert arguments[7] == rule.digest()

def test_group_put_rejects_large_or_non_json_bodies_before_authentication() -> None:
    client = TestClient(app, base_url="http://localhost")
    url = f"{PATH}/{WORKFLOW}"
    assert client.put(url, content=b"x" * (48 * 1024 + 1),
                      headers={"Content-Type": "application/json"}).status_code == 413
    assert client.put(url, content=b"test", headers={"Content-Type": "text/plain"}).status_code == 415


def test_invalid_drafts_are_reported_as_invalid_not_as_conflicts_or_outages(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(auth, "verify", lambda *_: MANAGER)
    monkeypatch.setenv("VAYAD_GROUP_COLLECTION_SANDBOX", "1")
    monkeypatch.setenv("VERCEL_ENV", "preview")
    monkeypatch.setenv("VAYAD_GROUP_COLLECTION_DATABASE_URL",
                       "postgresql://vayad_group_collection_login@fixture.example/fixtures")
    connect = MagicMock()
    db = connect.return_value.__enter__.return_value
    db.execute.return_value.fetchone.return_value = (True,)
    monkeypatch.setattr(psycopg, "connect", connect)
    rule = group_collection_rule("UTC").model_dump(mode="json", by_alias=True)

    def fail_with_invalid_zone(statement: str, *args: object) -> MagicMock:
        if "save_group_collection" in statement:
            raise psycopg.errors.InvalidParameterValue("time zone not recognized")
        return MagicMock(**{"fetchone.return_value": (True,)})

    db.execute.side_effect = fail_with_invalid_zone
    body = {"expected_revision": 0, "rule": rule, "scope": SCOPE}
    assert client_with_claims().put(f"{PATH}/{WORKFLOW}", json=body).status_code == 422
