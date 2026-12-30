"""Which addresses answer without a session. A new one must be added to the list below, with its reason."""
from collections.abc import Iterator
from uuid import uuid4

import pytest
from fastapi.dependencies.models import Dependant
from fastapi.routing import APIRoute
from fastapi.testclient import TestClient

from services.api.auth import principal
from services.api.main import app
from services.api.public_pages import public_page

OPEN = {
    # The same for everyone, and nothing about a person.
    "/api/v1/health", "/api/v1/capabilities", "/api/v1/settings/status", "/api/v1/settings/catalog",
    "/api/v1/settings/markets", "/api/v1/settings/policies/{document}", "/api/v1/designs/collection",
    # The secret in a client's link is the key.
    "/api/v1/pay-date/lookup", "/api/v1/pay-date/choose", "/api/v1/payment-portal/lookup",
    "/api/v1/reminders/lookup", "/api/v1/reminders/agree", "/api/v1/reminders/stop",
    # The signature of the service is the key.
    "/api/v1/message-apps/in/{account_id}",
    # Signed Apple V2 or authenticated Play Pub/Sub, followed by a fresh store lookup.
    "/api/v1/store/notifications/{store}",
    # A sign-in page sends the browser back here. The answer goes on to the app, which has the session.
    "/api/v1/mail/oauth/{provider}/callback", "/api/v1/account/deletion/apple/callback",
    # The scheduler's own secret is the key.
    "/api/v1/automation/internal/account-deletion", "/api/v1/store/internal/reconcile",
    "/api/v1/automation/internal/follow-ups", "/api/v1/automation/internal/messages", "/api/v1/automation/internal/recurring-drafts",
    # They ask for the session themselves.
    "/api/v1/assistant/propose", "/api/v1/assistant/chat", "/api/v1/assistant/terms", "/api/v1/assistant/report",
    # Invented records, and only on a developer's own computer.
    "/api/v1/demo/workspace",
}


def _routes(found: object) -> Iterator[APIRoute]:
    if isinstance(found, APIRoute):
        yield found
    for inner in getattr(getattr(found, "original_router", found), "routes", ()):
        yield from _routes(inner)


def _asks_who(needs: Dependant) -> bool:
    return needs.call is principal or any(_asks_who(inner) for inner in needs.dependencies)


ROUTES = list(_routes(app))


def test_only_listed_addresses_answer_without_a_session() -> None:
    assert len(ROUTES) > 60  # the walk reached the routers inside the app
    assert {route.path for route in ROUTES if not _asks_who(route.dependant)} == OPEN


def test_every_page_behind_a_clients_link_has_a_limit() -> None:
    # The payment page counts in the database, see supabase/proposals/payment-portal.sql.
    limited = {route.path for route in ROUTES if any(needs.call is public_page for needs in route.dependant.dependencies)}
    assert limited == {path for path in OPEN if path.startswith(("/api/v1/pay-date/", "/api/v1/reminders/"))}


@pytest.mark.parametrize("route", [r for r in ROUTES if r.path not in OPEN and r.path != "/api/v1/templates"],
                         ids=lambda r: r.operation_id or r.name)
def test_nobody_gets_an_answer_without_a_session(route: APIRoute) -> None:
    path = route.path_format.format_map({name: uuid4() for name in route.param_convertors})
    with TestClient(app, base_url="http://127.0.0.1") as client:
        for method in route.methods or ():
            answer = client.request(method, path, json={} if method in ("POST", "PUT") else None)
            assert answer.status_code in (401, 403, 404, 422, 503), (method, path)


BODIES = [b"", b"{", b"[" * 16_000, b'{"a":' * 3_000, b"1" * 16_000, b"\xff\xfe", b"null", b'{"a":NaN}', b'{"token":"\\ud800\\u0000"}']


@pytest.mark.parametrize("body", BODIES, ids=lambda body: repr(body[:8]))
def test_a_broken_body_is_refused_without_repeating_it(body: bytes) -> None:
    with TestClient(app, base_url="http://127.0.0.1", raise_server_exceptions=False) as client:
        for route in ROUTES:
            if route.path in OPEN and "POST" in (route.methods or ()):
                answer = client.post(route.path, content=body, headers={"content-type": "application/json"})
                assert 400 <= answer.status_code < 500 or answer.status_code == 503, route.path
                assert answer.json().keys() == {"detail"} and len(answer.content) < 200


def test_no_guest_entry_or_invoice_routes() -> None:
    assert not any(route.path.startswith("/api/v1/guest/") for route in ROUTES)
