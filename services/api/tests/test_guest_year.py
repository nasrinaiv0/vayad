"""An email-only invitation has no authority over any customer identity."""
import json
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime
from typing import Any
from unittest.mock import MagicMock
from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from starlette.datastructures import State

from services.api import auth, guest_year, public_pages
from services.api.main import app
from services.api.tests.test_domain_security import SESSION_ID, USER_ID, _keys, token

PATH = "/api/v1/guest/entry"
APPROVED = "sponsored@example.test"
LABEL = "1" * 32
ADDRESS = f"review-{LABEL}@review.vayad.invalid"
SERVICE_KEY = "z" * 48
KEY = "sb_publishable_synthetic_test_data"
UNTIL = datetime(2027, 12, 28, 1, 0, tzinfo=UTC)


@pytest.fixture()
def setup(monkeypatch: pytest.MonkeyPatch) -> Iterator[tuple[TestClient, MagicMock, MagicMock, dict[str, Any]]]:
    private, config = _keys()
    monkeypatch.setenv("VAYAD_GUEST_ADMIN_EMAIL", " Sponsored@Example.Test ")
    monkeypatch.setenv("VAYAD_GUEST_REVIEW_IDENTITY", f"{USER_ID}:{LABEL}:{SERVICE_KEY}")
    resolver = auth.SupabaseMembershipResolver("fixture.supabase.co", KEY)
    monkeypatch.setattr(app, "state", State({"jwt_config": config, "membership_resolver": resolver}))
    monkeypatch.setattr(public_pages, "door", public_pages.Door())
    monkeypatch.setattr(guest_year, "configured_database_url", lambda: "test")
    monkeypatch.setattr(auth.SupabaseMembershipResolver, "resolve",
                        lambda self, signed, workspace: auth.Membership("owner", False))
    connection, db = MagicMock(), MagicMock()
    reply = connection.return_value.getresponse.return_value.__enter__.return_value
    reply.status = 200
    reply.headers.get_content_type.return_value = "application/json"
    response: dict[str, Any] = {
        "access_token": token(private, email=ADDRESS), "refresh_token": "synthetic-refresh", "expires_in": 300,
        "user": {"id": USER_ID, "email": ADDRESS, "app_metadata": {"vayad_review": True},
                 "user_metadata": {"private": "hidden"}},
    }
    reply.read.side_effect = lambda limit: json.dumps(response).encode()
    monkeypatch.setattr(guest_year, "HTTPSConnection", connection, raising=False)
    db.enabled = True
    db.until = UNTIL
    db.execute.return_value.fetchone.side_effect = lambda: (
        db.enabled if "review_enabled" in db.execute.call_args.args[0] else db.until,
    )

    @contextmanager
    def database(_: str) -> Iterator[MagicMock]:
        yield db

    monkeypatch.setattr(guest_year, "draft_database", database)
    with TestClient(app, base_url="http://localhost") as api:
        yield api, connection, db, response


Setup = tuple[TestClient, MagicMock, MagicMock, dict[str, Any]]


@pytest.mark.parametrize("email", ["", "sponsored", APPROVED + ",other@example.test", "*@example.test", "other@example.test"])
def test_missing_or_incorrect_invitation_never_calls_auth(setup: Setup, monkeypatch: pytest.MonkeyPatch,
                                                         email: str) -> None:
    api, connection, db, _ = setup
    monkeypatch.setenv("VAYAD_GUEST_ADMIN_EMAIL", email)
    result = api.post(PATH, json={"email": APPROVED})
    assert result.status_code == 403 and APPROVED not in result.text
    connection.assert_not_called()
    db.execute.assert_not_called()


@pytest.mark.parametrize("machine", ["", "customer@example.test", f"{USER_ID}:{APPROVED}:{SERVICE_KEY}",
                                     f"{USER_ID}:{LABEL}:short"])
def test_unprovisioned_or_customer_target_rejected(setup: Setup, monkeypatch: pytest.MonkeyPatch,
                                                 machine: str) -> None:
    api, connection, _, _ = setup
    monkeypatch.setenv("VAYAD_GUEST_REVIEW_IDENTITY", machine)
    assert api.post(PATH, json={"email": APPROVED}).status_code == 403
    connection.assert_not_called()


def test_skip_and_signed_in_callers_cannot_claim(setup: Setup) -> None:
    api, connection, _, _ = setup
    for fields in ({}, {"email": APPROVED, "owner": USER_ID}, {"email": APPROVED, "plan": "annual"}):
        assert api.post(PATH, json=fields).status_code == 422
    for key in ("Authorization", "X-Vayad-Workspace"):
        assert api.post(PATH, headers={key: "synthetic"}, json={"email": APPROVED}).status_code == 403
    assert api.post(PATH + "?email=other", json={"email": APPROVED}).status_code == 422
    assert api.post(PATH, json={"email": "wrong@example.test"}).status_code == 403
    assert api.post("/api/v1/account/guest-year", json={}).status_code == 404
    connection.assert_not_called()


def test_one_year_only_for_dedicated_session(setup: Setup) -> None:
    api, connection, db, response = setup
    result = api.post(PATH, json={"email": APPROVED.upper()})
    assert result.status_code == 200
    assert result.json() == {**{k: response[k] for k in ("access_token", "refresh_token", "expires_in")},
                             "user": {"id": USER_ID, "email": ADDRESS}, "valid_until": "2027-12-28T01:00:00Z"}
    assert result.headers["cache-control"] == "no-store"
    assert all(v not in result.text for v in (APPROVED, "hidden", SERVICE_KEY))
    connection.assert_called_once_with("fixture.supabase.co", timeout=5)
    (method, path), request = connection.return_value.request.call_args
    assert (method, path) == ("POST", "/auth/v1/token?grant_type=password")
    assert json.loads(request["body"]) == {"email": ADDRESS, "password": SERVICE_KEY}
    assert request["headers"]["apikey"] == KEY
    sql, args = db.execute.call_args.args
    assert "vayad_private.claim_guest_year(" in sql
    assert args == (UUID(USER_ID), UUID(SESSION_ID), "aal1", ADDRESS)


@pytest.mark.parametrize("bad", ["uuid", "address", "metadata", "token", "factor", "expired", "redirect", "broken"])
def test_bad_provider_data_is_never_returned(setup: Setup, bad: str) -> None:
    api, connection, db, response = setup
    reply = connection.return_value.getresponse.return_value.__enter__.return_value
    if bad == "uuid":
        response["user"]["id"] = SESSION_ID
    if bad == "address":
        response["user"]["email"] = APPROVED
    if bad == "metadata":
        response["user"]["app_metadata"] = {}
    if bad == "token":
        response["access_token"] = "not-a-jwt"
    if bad == "factor":
        response["user"]["factors"] = [{"status": "verified"}]
    if bad == "expired":
        db.until = None
    if bad == "redirect":
        reply.status = 307
    if bad == "broken":
        reply.read.side_effect = TimeoutError
    result = api.post(PATH, json={"email": APPROVED})
    assert result.status_code in (403, 503)
    assert all(v not in result.text for v in (APPROVED, ADDRESS, SERVICE_KEY, "synthetic-refresh"))
    if bad != "expired":
        assert all("claim_guest_year" not in c.args[0] for c in db.execute.call_args_list)
    if bad == "redirect":
        assert connection.return_value.request.call_count == 1


def test_session_assurance_and_personal_workspace_still_required(setup: Setup,
                                                                monkeypatch: pytest.MonkeyPatch) -> None:
    api, _, db, _ = setup
    for membership in (None, auth.Membership("member", True)):
        monkeypatch.setattr(auth.SupabaseMembershipResolver, "resolve", MagicMock(return_value=membership))
        assert api.post(PATH, json={"email": APPROVED}).status_code == 403
    assert all("claim_guest_year" not in c.args[0] for c in db.execute.call_args_list)


def test_paused_review_does_not_open_a_provider_session(setup: Setup) -> None:
    api, connection, db, _ = setup
    db.enabled = False
    result = api.post(PATH, json={"email": APPROVED})
    assert result.status_code == 403
    connection.assert_not_called()
    db.execute.assert_called_once_with("select vayad_private.review_enabled()")
