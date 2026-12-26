from contextlib import nullcontext
from unittest.mock import Mock

import psycopg
import pytest
from fastapi.testclient import TestClient
from psycopg.errors import (
    CheckViolation,
    ForeignKeyViolation,
    InsufficientPrivilege,
    UniqueViolation,
)
from pydantic import ValidationError
from starlette.datastructures import State

from services.api import auth, draft_persistence, personal_drafts
from services.api.database import DATABASE_CA
from services.api.draft_persistence import LegacyDraft
from services.api.draft_snapshots import MAX_SNAPSHOT_BYTES, create_snapshot
from services.api.main import app
from services.api.tests.test_domain_security import WORKSPACE_ID, _keys, token
from services.api.tests.test_draft_snapshots import payload

PATH = "/api/v1/personal/drafts/93000000-0000-4000-8000-000000000001"
DSN = "postgresql://vayad_draft_login@db.example/vayad"


@pytest.fixture
def api(monkeypatch: pytest.MonkeyPatch) -> tuple[TestClient, dict[str, str], Mock]:
    private, config = _keys()
    resolver = Mock(spec=auth.MembershipResolver)
    resolver.resolve.return_value = auth.Membership("owner", True)
    monkeypatch.setattr(app, "state", State({"jwt_config": config, "membership_resolver": resolver}))
    monkeypatch.setenv("VAYAD_COMPLETE_DRAFTS_ENABLED", "1")
    monkeypatch.setenv("VAYAD_DRAFT_DATABASE_URL", DSN)
    connect = Mock(return_value=nullcontext(Mock()))
    monkeypatch.setattr(personal_drafts, "draft_database", connect)
    return TestClient(app, base_url="https://localhost"), {
        "Authorization": "Bearer " + token(private), "X-Vayad-Workspace": "personal",
    }, connect


def test_personal_drafts_fail_closed(
    api: tuple[TestClient, dict[str, str], Mock], monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, headers, connect = api
    assert client.get(PATH).status_code == 401
    assert client.get(PATH, headers=headers | {"X-Vayad-Workspace": WORKSPACE_ID}).status_code == 403
    assert client.post(PATH, json=payload() | {"totals": {}}, headers=headers).status_code == 422
    monkeypatch.delenv("VAYAD_COMPLETE_DRAFTS_ENABLED")
    assert client.get(PATH, headers=headers).status_code == 503
    connect.assert_not_called()


def test_only_free_catalog_references_survive_an_authenticated_save(
    api: tuple[TestClient, dict[str, str], Mock], monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, headers, connect = api
    choice = {"id": "VAY-001", "orientation": "landscape"}
    for invalid in (
        choice | {"id": "VAY-006"},  # premium
        choice | {"id": "VAY-008"},  # unreleased
        choice | {"id": "VAY-999"},
        choice | {"orientation": "wide"},
        choice | {"tier": "free"},
        {"id": "VAY-001"},
    ):
        body = payload() | {"presentation": {"catalog_template": invalid}}
        assert client.post(PATH, json=body, headers=headers).status_code == 422
    body = payload() | {"presentation": {"catalog_template": choice}}
    assert client.post(PATH, json=body).status_code == 401
    connect.assert_not_called()
    save = Mock(side_effect=lambda _db, *, principal, draft_id, content: create_snapshot(content))
    monkeypatch.setattr(personal_drafts, "save_personal_draft", save)
    response = client.post(PATH, json=body, headers=headers)
    assert response.status_code == 200
    assert response.json()["snapshot"]["content"]["presentation"]["catalog_template"] == choice


def test_snapshot_body_limit_is_scoped_to_the_draft_boundary() -> None:
    client = TestClient(app, base_url="https://localhost")
    headers = {"content-type": "application/json"}
    body = b" " * 20_000 + b"{}"
    assert client.post(PATH, content=body, headers=headers).status_code == 401
    assert client.post("/api/v1/draft/quote", content=body, headers=headers).status_code == 413
    oversize = client.post(PATH, content=b" " * (MAX_SNAPSHOT_BYTES + 1), headers=headers)
    assert oversize.status_code == 413
    assert oversize.headers["cache-control"] == "no-store"


@pytest.mark.parametrize("url", ["fictional invalid string", "postgresql://postgres@db.example/vayad",
                                 DSN + "?hostaddr=127.0.0.1"])
def test_settings_reports_only_valid_draft_configuration(
    api: tuple[TestClient, dict[str, str], Mock], monkeypatch: pytest.MonkeyPatch, url: str,
) -> None:
    client, headers, connect = api
    assert client.get("/api/v1/settings/status").json()["capabilities"]["complete_drafts_configured"]
    monkeypatch.setenv("VAYAD_DRAFT_DATABASE_URL", url)
    status = client.get("/api/v1/settings/status")
    assert status.status_code == 200
    assert status.json()["capabilities"]["complete_drafts_configured"] is False
    assert url not in status.text
    assert client.get(PATH, headers=headers).status_code == 503
    connect.assert_not_called()


def test_draft_database_requires_verified_tls_and_uses_scoped_role(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    connection = Mock()
    connect = Mock(return_value=nullcontext(connection))
    monkeypatch.setattr(psycopg, "connect", connect)
    # Supabase's pooler reads the project from the user name: <login>.<20 letter project reference>.
    pooled = DSN.replace("vayad_draft_login", "vayad_draft_login." + "a" * 20)
    draft_persistence.validate_draft_database_url(pooled)
    for url in (DSN.replace("vayad_draft_login", "postgres"), DSN + "?hostaddr=127.0.0.1",
                pooled.replace("vayad_draft_login", "postgres"), pooled.replace("a@", "a.b@"),
                pooled.replace("aa@", "@"), DSN.replace("vayad_draft_login", "vayad_draft_login.")):
        with (
            pytest.raises(ValueError, match="Dedicated draft database URI required"),
            draft_persistence.draft_database(url),
        ):
            pytest.fail("Invalid database URI connected")
    connect.assert_not_called()

    url = DSN + "?sslmode=disable"
    with draft_persistence.draft_database(url) as database:
        assert database is connection
    assert connect.call_args.kwargs["sslmode"] == "verify-full"
    assert connect.call_args.kwargs["sslrootcert"] == DATABASE_CA
    connection.execute.assert_any_call("set local role vayad_draft_api")


def test_authoritative_save_and_non_disclosing_lookup(
    api: tuple[TestClient, dict[str, str], Mock], monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, headers, _ = api
    save = Mock(side_effect=lambda _db, *, principal, draft_id, content: create_snapshot(content))
    monkeypatch.setattr(personal_drafts, "save_personal_draft", save)
    response = client.post(PATH, json=payload(), headers=headers)
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    assert response.json()["snapshot"]["totals"]["total"] == "1008.00"
    assert save.call_args.kwargs["principal"].workspace.startswith("personal:")
    load = Mock(side_effect=[None, LegacyDraft(), InsufficientPrivilege()])
    monkeypatch.setattr(personal_drafts, "read_personal_draft", load)
    assert client.get(PATH, headers=headers).status_code == 404
    assert client.get(PATH, headers=headers).json() == {"status": "legacy"}
    assert client.get(PATH, headers=headers).status_code == 403
    save.side_effect = UniqueViolation("private database detail")
    conflict = client.post(PATH, json=payload(), headers=headers)
    assert conflict.status_code == 409
    assert "private database detail" not in conflict.text and "number" not in conflict.text
    used = Mock(spec=UniqueViolation, diag=Mock(constraint_name="invoice_number_used"))
    save.side_effect = type("Used", (UniqueViolation,), {"diag": used.diag})("private database detail")
    taken = client.post(PATH, json=payload(), headers=headers)
    assert (taken.status_code, taken.json()) == (422, {"detail": "This invoice number is already used. Choose another one."})
    paid = type("Paid", (CheckViolation,), {"diag": Mock(constraint_name="invoice_currency_paid")})
    save.side_effect = paid("private database detail")
    other_currency = client.post(PATH, json=payload(), headers=headers)
    assert (other_currency.status_code, other_currency.json()) == (422, {
        "detail": "This invoice has recorded payments. Keep its currency, or remove the payments first."})
    save.side_effect = type("Other", (CheckViolation,), {"diag": Mock(constraint_name="complete_draft_shape")})()
    assert client.post(PATH, json=payload(), headers=headers).status_code == 503
    save.side_effect = ForeignKeyViolation("private database detail")
    missing_predecessor = client.post(PATH, json=payload() | {
        "previous_draft_id": "93000000-0000-4000-8000-000000000002",
    }, headers=headers)
    assert missing_predecessor.status_code == 404
    assert missing_predecessor.json() == {"detail": "Previous complete draft not found"}


def test_delete_current_snapshot_requires_verified_personal_session(
    api: tuple[TestClient, dict[str, str], Mock], monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, headers, connect = api
    assert client.delete(PATH).status_code == 401
    assert client.delete(PATH, headers=headers | {"X-Vayad-Workspace": WORKSPACE_ID}).status_code == 403
    assert client.delete(PATH, headers=headers).status_code == 503
    connect.assert_not_called()
    monkeypatch.setenv("VAYAD_DRAFT_PRIVACY_ENABLED", "1")
    delete = Mock(side_effect=["deleted", "deleted", "missing", "stale", InsufficientPrivilege()])
    monkeypatch.setattr(personal_drafts, "delete_personal_draft", delete)
    for status in (204, 204, 404, 409, 403):
        response = client.delete(PATH, headers=headers)
        assert response.status_code == status
        assert response.headers["cache-control"] == "no-store"
        if status == 204:
            assert response.content == b""


def test_paged_records_require_verified_identity_and_validate_the_cursor(
    api: tuple[TestClient, dict[str, str], Mock], monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, headers, connect = api
    path = "/api/v1/personal/records/drafts"
    assert client.get(path).status_code == 401
    assert client.get(path, headers=headers).status_code == 503
    monkeypatch.setenv("VAYAD_DRAFT_PRIVACY_ENABLED", "1")
    assert client.get(path + "?after=not-a-uuid", headers=headers).status_code == 422
    assert client.get(path.replace("drafts", "workspace"), headers=headers).status_code == 422
    connect.assert_not_called()
    database = Mock()
    connect.return_value = nullcontext(database)
    database.execute.return_value.fetchall.return_value = []
    response = client.get(path, headers=headers)
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    assert response.json() == {"version": 2, "section": "drafts", "records": [], "next_after": None}


def test_personal_summary_is_scoped_bounded_and_fail_closed(
    api: tuple[TestClient, dict[str, str], Mock], monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, headers, connect = api
    summary = "/api/v1/personal/summary"
    assert client.get(summary).status_code == 401
    assert client.get(summary, headers=headers | {"X-Vayad-Workspace": WORKSPACE_ID}).status_code == 403
    assert client.get(summary, headers=headers).status_code == 503
    connect.assert_not_called()

    monkeypatch.setenv("VAYAD_PERSONAL_SUMMARY_ENABLED", "1")
    assert client.get("/api/v1/capabilities").json()["personal_summary_configured"] is True
    assert client.get(summary, headers=headers, params={"period": "4d"}).status_code == 422
    connect.assert_not_called()

    database = connect.return_value.enter_result
    database.execute.return_value.fetchone.return_value = (
        ('{"as_of":"2026-12-08T12:00:00Z","starts_at":"2026-11-08T12:00:00Z",'
        '"personal_client_count":1,"currencies":['
        '{"currency":"KWD","complete_count":1,"legacy_count":0,"provisional_total":"2.468"},'
        '{"currency":"PHP","complete_count":0,"legacy_count":2,"provisional_total":null}]}'),
    )
    response = client.get(summary, headers=headers)
    assert response.status_code == 200
    assert response.json()["currencies"][0]["provisional_total"] == "2.468"
    assert response.json()["currencies"][1]["provisional_total"] is None
    assert response.headers["cache-control"] == "no-store"
    statement, query_args = database.execute.call_args.args
    assert "read_personal_summary" in statement
    assert len(query_args) == 4 and query_args[-1] == 30

    database.execute.side_effect = psycopg.errors.ProgramLimitExceeded("private schema detail")
    unavailable = client.get(summary, headers=headers)
    assert unavailable.status_code == 422 and "private schema detail" not in unavailable.text


def test_personal_summary_rejects_corrupt_and_double_counted_amounts() -> None:
    base: dict[str, object] = {"currency": "KWD", "complete_count": 1, "legacy_count": 0,
                              "provisional_total": "1.234"}
    for data in (
        base | {"provisional_total": "1.23"},
        base | {"provisional_total": None},
        base | {"complete_count": 0, "legacy_count": 1},
        base | {"currency": "XXX"},
    ):
        with pytest.raises(ValidationError):
            draft_persistence.PersonalCurrencySummary.model_validate(data)


def _principal(premium: bool) -> auth.VerifiedPrincipal:
    return auth.VerifiedPrincipal(subject="11111111-1111-4111-8111-111111111111",
                                  workspace="personal:11111111-1111-4111-8111-111111111111", premium=premium,
                                  role="owner", session_id="22222222-2222-4222-8222-222222222222", assurance="aal1")


def test_premium_designs_are_saved_only_for_a_plan_that_includes_them(
    api: tuple[TestClient, dict[str, str], Mock], monkeypatch: pytest.MonkeyPatch,
) -> None:
    from services.api.designs import BUILT_IN
    client, headers, _ = api
    body = payload() | {"presentation": {"design": BUILT_IN["minimal"].model_dump(mode="json")}}
    save = Mock(side_effect=lambda _db, *, principal, draft_id, content: create_snapshot(content))
    monkeypatch.setattr(personal_drafts, "save_personal_draft", save)
    # Cloud storage itself is paid, irrespective of the layout.
    monkeypatch.setattr(auth, "verify", lambda *_: _principal(premium=False))
    for record in (body, payload()):
        refused = client.post(PATH, json=record, headers=headers)
        assert refused.status_code == 403
        assert refused.json() == {"detail": "Active subscription required"}
    save.assert_not_called()
    monkeypatch.setattr(auth, "verify", lambda *_: _principal(premium=True))
    assert client.post(PATH, json=payload(), headers=headers).status_code == 200
    allowed = client.post(PATH, json=body, headers=headers)
    assert allowed.status_code == 200
    assert allowed.json()["snapshot"]["content"]["presentation"]["design"]["name"] == "Minimal Luxe"


def test_capabilities_report_premium_designs_only_from_a_verified_plan(
    api: tuple[TestClient, dict[str, str], Mock], monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, headers, _ = api
    assert client.get("/api/v1/capabilities").json()["premium_designs"] is False
    monkeypatch.setattr(auth, "verify", lambda *_: _principal(premium=False))
    assert client.get("/api/v1/capabilities", headers=headers).json()["premium_designs"] is False
    monkeypatch.setattr(auth, "principal", lambda _request: _principal(premium=True))
    assert client.get("/api/v1/capabilities", headers=headers).json()["premium_designs"] is True
