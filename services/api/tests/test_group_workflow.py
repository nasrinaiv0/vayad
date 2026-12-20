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
    subject=str(UUID(int=125)), workspace=str(WORKSPACE), premium=True, role="owner",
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


def sandbox_database(monkeypatch: pytest.MonkeyPatch) -> MagicMock:
    monkeypatch.setattr(auth, "verify", lambda *_: MANAGER)
    monkeypatch.setenv("VAYAD_GROUP_COLLECTION_SANDBOX", "1")
    monkeypatch.setenv("VERCEL_ENV", "preview")
    monkeypatch.setenv("VAYAD_GROUP_COLLECTION_DATABASE_URL",
                       "postgresql://vayad_group_collection_login@fixture.example/fixtures")
    connect = MagicMock()
    monkeypatch.setattr(psycopg, "connect", connect)
    db = MagicMock()
    connect.return_value.__enter__.return_value = db
    return db


@pytest.mark.parametrize(("changed", "expected"), [
    ({}, 200), ({"rule": {"retired": True}}, 200), ({"status": "stopped"}, 409), ({"revision": 4}, 409),
    ({"active_revision": 3}, 409), ({"id": str(UUID(int=999))}, 503),
])
def test_replayed_command_cannot_present_old_status_as_current(
    monkeypatch: pytest.MonkeyPatch, changed: dict[str, object], expected: int,
) -> None:
    db = sandbox_database(monkeypatch)
    rule = group_collection_rule()
    result = {"id": str(WORKFLOW), "revision": 3, "active_revision": 2, "status": "paused"}
    current = {**result, "name": rule.name, "rule": rule.model_dump(mode="json", by_alias=True),
               "scope": SCOPE, "connection_id": str(UUID(int=9)), **changed}
    db.execute.return_value.fetchone.side_effect = [(True,), (result,), (current,)]
    command = {"command_id": str(UUID(int=321)), "expected_revision": 3, "expected_status": "active", "action": "pause"}
    response = client_with_claims().post(f"{PATH}/{WORKFLOW}/control", json=command)
    assert response.status_code == expected, response.text
    if expected == 200:
        assert response.json() == result
    assert len([call for call in db.execute.call_args_list if "control_group_collection" in call.args[0]]) == 1


@pytest.mark.parametrize("changed", [
    {"id": str(UUID(int=999))}, {"revision": 4}, {"active_revision": None}, {"active_revision": 5},
    {"status": "draft"}, {"status": "active"},
])
def test_invalid_command_receipt_is_rejected_before_commit(
    monkeypatch: pytest.MonkeyPatch, changed: dict[str, object],
) -> None:
    db = sandbox_database(monkeypatch)
    result = {"id": str(WORKFLOW), "revision": 3, "active_revision": 2, "status": "paused", **changed}
    db.execute.return_value.fetchone.side_effect = [(True,), (result,)]
    command = {"command_id": str(UUID(int=321)), "expected_revision": 3, "expected_status": "active", "action": "pause"}
    response = client_with_claims().post(f"{PATH}/{WORKFLOW}/control", json=command)
    assert response.status_code == 503, response.text


@pytest.mark.parametrize("changed", [
    {"revision": 2}, {"id": str(UUID(int=999))}, {"connection_id": str(UUID(int=9))},
    {"scope": {**SCOPE, "all_clients": False, "client_ids": [str(UUID(int=22))]}},
    {"rule": group_collection_rule("Europe/Paris").model_dump(mode="json", by_alias=True)},
])
def test_saving_does_not_accept_a_different_revision(
    monkeypatch: pytest.MonkeyPatch, changed: dict[str, object],
) -> None:
    db = sandbox_database(monkeypatch)
    rule = group_collection_rule().model_dump(mode="json", by_alias=True)
    current = {"id": str(WORKFLOW), "revision": 1, "active_revision": None, "status": "draft",
               "name": rule["name"], "rule": rule, "scope": SCOPE, "connection_id": None, **changed}
    db.execute.return_value.fetchone.side_effect = [(True,), (current,)]
    body = {"expected_revision": 0, "rule": rule, "scope": SCOPE}
    response = client_with_claims().put(f"{PATH}/{WORKFLOW}", json=body)
    assert response.status_code == 503, response.text


def test_invalid_drafts_are_reported_as_invalid_not_as_conflicts_or_outages(monkeypatch: pytest.MonkeyPatch) -> None:
    db = sandbox_database(monkeypatch)
    rule = group_collection_rule("UTC").model_dump(mode="json", by_alias=True)

    def fail_with_invalid_zone(statement: str, *args: object) -> MagicMock:
        if "save_group_collection" in statement:
            raise psycopg.errors.InvalidParameterValue("time zone not recognized")
        return MagicMock(**{"fetchone.return_value": (True,)})

    db.execute.side_effect = fail_with_invalid_zone
    body = {"expected_revision": 0, "rule": rule, "scope": SCOPE}
    assert client_with_claims().put(f"{PATH}/{WORKFLOW}", json=body).status_code == 422
