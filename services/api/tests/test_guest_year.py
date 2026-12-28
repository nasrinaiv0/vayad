"""The client can request a complimentary year only for its current verified personal account."""
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime
from typing import Any
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient

from services.api import auth
from services.api.main import app

PATH = "/api/v1/account/guest-year"
APPROVED = "sponsored@example.test"
ACTOR, SESSION = uuid4(), uuid4()


def signed_in(**updates: Any) -> auth.VerifiedPrincipal:
    values = {"subject": str(ACTOR), "workspace": f"personal:{ACTOR}", "role": "owner",
                  "session_id": str(SESSION), "assurance": "aal2", "premium": False, "email": APPROVED}
    return auth.VerifiedPrincipal(**{**values, **updates})


@pytest.fixture()
def api(monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    monkeypatch.setenv("VAYAD_GUEST_ADMIN_EMAIL", "  Sponsored@Example.Test  ")
    monkeypatch.delenv("VAYAD_COMPLETE_DRAFTS_ENABLED", raising=False)
    try:
        with TestClient(app, base_url="http://localhost") as client:
            yield client
    finally:
        app.dependency_overrides.pop(auth.principal, None)


def test_verified_session_required_before_offer(api: TestClient) -> None:
    assert api.post(PATH, json={}).status_code == 401


@pytest.mark.parametrize("changes", [
    {"email": None}, {"email": "different@example.test"}, {"email": "sponsored+other@example.test"},
    {"session_id": None}, {"assurance": None}, {"workspace": "other"}, {"role": "member"},
])
def test_rejects_wrong_address_scope_or_missing_live_session(api: TestClient, changes: dict[str, Any]) -> None:
    app.dependency_overrides[auth.principal] = lambda: signed_in(**changes)
    result = api.post(PATH, json={})
    assert result.status_code == 403
    assert APPROVED not in result.text.lower()


@pytest.mark.parametrize("body", [{"email": APPROVED}, {"admin": True}, {"duration": 500}, {"plan": "annual"}])
def test_client_cannot_select_email_privileges_or_expiry(api: TestClient, body: dict[str, Any]) -> None:
    app.dependency_overrides[auth.principal] = signed_in_owner
    assert api.post(PATH, json=body).status_code == 422


def signed_in_owner() -> auth.VerifiedPrincipal:
    return signed_in()


def test_no_grant_if_config_or_storage_is_unavailable(api: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    app.dependency_overrides[auth.principal] = signed_in_owner
    assert api.post(PATH, json={}).status_code == 503
    for text in ("", "sponsored", APPROVED + ",other@example.test", "*@example.test"):
        monkeypatch.setenv("VAYAD_GUEST_ADMIN_EMAIL", text)
        assert api.post(PATH, json={}).status_code == 503


def test_private_rpc_uses_server_member_and_returns_only_expiry(api: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    from services.api import guest_year

    calls: list[tuple[Any, ...]] = []
    until: datetime | None = datetime(2027, 12, 28, 1, 0, tzinfo=UTC)

    class DB:
        def execute(self, sql: str, args: tuple[Any, ...]) -> DB:
            assert "vayad_private.claim_guest_year(" in sql
            assert APPROVED not in sql
            calls.append(args)
            return self

        def fetchone(self) -> tuple[datetime | None]:
            return (until,)

    @contextmanager
    def connection(_: str) -> Iterator[DB]:
        yield DB()

    monkeypatch.setattr(guest_year, "draft_database", connection)
    monkeypatch.setattr(guest_year, "configured_database_url", lambda: "test")
    app.dependency_overrides[auth.principal] = signed_in_owner
    result = api.post(PATH, json={})
    assert result.status_code == 200
    assert result.json() == {"valid_until": "2027-12-28T01:00:00Z"}
    assert result.headers["cache-control"] == "no-store"
    assert calls == [(UUID(str(ACTOR)), SESSION, "aal2", APPROVED)]
    until = None
    assert api.post(PATH, json={}).status_code == 409
