"""Aries assistant: privacy of the request, approved routing, strict output, and fail-closed access."""
from __future__ import annotations

import json
from datetime import date
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from services.api import assistant
from services.api.assistant import AssistantRequest, _RateLimiter, propose
from services.api.designs import DEFAULT_MODELS, OPENROUTER_URL
from services.api.main import app

REQUEST = AssistantRequest(message="Invoice Atlas Hotel 3 hours design at 1500", currency="PHP", today=date(2026, 12, 8))
BODY = {"message": REQUEST.message, "currency": "PHP", "today": "2026-12-08"}


def reply(proposal: object) -> bytes:
    return json.dumps({"choices": [{"message": {"content": json.dumps({"proposal": proposal})}}]}).encode()


def test_only_the_request_text_currency_and_date_reach_the_provider_with_zero_retention() -> None:
    sent: dict[str, object] = {}

    def post(url: str, body: bytes, headers: dict[str, str], timeout: float) -> bytes:
        sent.update(url=url, body=json.loads(body), headers=headers)
        return reply({"kind": "draft", "client": "Atlas Hotel", "description": "Design", "quantity": "3", "unit": "hr", "unit_price": "1500"})

    result = propose(REQUEST, key="sk-or-test", models=DEFAULT_MODELS, post=post)
    assert result.proposal.kind == "draft"
    assert sent["url"] == OPENROUTER_URL
    payload = sent["body"]
    assert isinstance(payload, dict)
    assert payload["provider"] == {"data_collection": "deny", "zdr": True}
    assert payload["models"] == list(DEFAULT_MODELS)
    user = json.loads(payload["messages"][1]["content"])
    assert user == {"message": REQUEST.message, "home_currency": "PHP", "today": "2026-12-08"}


@pytest.mark.parametrize("proposal", [
    {"kind": "draft", "client": "A", "description": "Design", "quantity": "3", "unit": "hr", "unit_price": "₱1,500"},
    {"kind": "draft", "client": "A", "description": "", "quantity": "3", "unit": "hr", "unit_price": "1500"},
    {"kind": "navigate", "target": "payments"},
    {"kind": "answer", "text": "x" * 601},
    {"kind": "issue_invoice", "number": "INV-1"},
    {"kind": "unknown", "note": "extra fields are refused"},
])
def test_model_output_outside_the_closed_schema_is_refused(proposal: object) -> None:
    with pytest.raises(ValidationError):
        propose(REQUEST, key="k", models=DEFAULT_MODELS, post=lambda *_: reply(proposal))


def test_requests_are_bounded_and_printable() -> None:
    with pytest.raises(ValidationError):
        AssistantRequest(message="x" * 501, currency="PHP", today=date(2026, 12, 8))
    with pytest.raises(ValidationError):
        AssistantRequest(message="hi\x00", currency="PHP", today=date(2026, 12, 8))
    with pytest.raises(ValidationError):
        AssistantRequest(message="hi", currency="php", today=date(2026, 12, 8))


def test_rate_limit_is_per_account() -> None:
    limiter = _RateLimiter()
    assert all(limiter.allow("a", 0.0) for _ in range(assistant.MAX_PER_WINDOW))
    assert not limiter.allow("a", 1.0)
    assert limiter.allow("b", 1.0)
    assert limiter.allow("a", assistant.WINDOW_S + 1.0)


def test_endpoint_requires_a_verified_session() -> None:
    response = TestClient(app, base_url="https://localhost").post("/api/v1/assistant/propose", json=BODY)
    assert response.status_code == 401


def test_endpoint_fails_closed_without_a_key(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(assistant, "principal", lambda _request: SimpleNamespace(subject="u1"))
    monkeypatch.delenv("VAYAD_OPENROUTER_API_KEY", raising=False)
    assert TestClient(app, base_url="https://localhost").post("/api/v1/assistant/propose", json=BODY).status_code == 503


def test_endpoint_returns_a_validated_proposal_and_never_leaks_provider_errors(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(assistant, "principal", lambda _request: SimpleNamespace(subject="u2"))
    monkeypatch.setenv("VAYAD_OPENROUTER_API_KEY", "sk-or-test")
    monkeypatch.setattr(assistant, "limiter", _RateLimiter())
    monkeypatch.setattr(assistant, "transport", lambda *_: reply({"kind": "navigate", "target": "clients"}))
    client = TestClient(app, base_url="https://localhost")
    ok = client.post("/api/v1/assistant/propose", json=BODY)
    assert ok.status_code == 200
    assert ok.json() == {"source": "model", "proposal": {"kind": "navigate", "target": "clients"}}

    def broken(*_: object) -> bytes:
        raise OSError("provider said: secret detail")
    monkeypatch.setattr(assistant, "transport", broken)
    failed = client.post("/api/v1/assistant/propose", json=BODY)
    assert failed.status_code == 503
    assert "secret" not in failed.text


def test_endpoint_rate_limits_each_account(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(assistant, "principal", lambda _request: SimpleNamespace(subject="u3"))
    monkeypatch.setenv("VAYAD_OPENROUTER_API_KEY", "sk-or-test")
    monkeypatch.setattr(assistant, "limiter", _RateLimiter())
    monkeypatch.setattr(assistant, "transport", lambda *_: reply({"kind": "unknown"}))
    client = TestClient(app, base_url="https://localhost")
    codes = [client.post("/api/v1/assistant/propose", json=BODY).status_code for _ in range(assistant.MAX_PER_WINDOW + 1)]
    assert codes[:-1] == [200] * assistant.MAX_PER_WINDOW
    assert codes[-1] == 429


def test_capability_is_off_without_verified_identity_or_key(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("VAYAD_OPENROUTER_API_KEY", raising=False)
    assert TestClient(app, base_url="https://localhost").get("/api/v1/capabilities").json()["ai_assistant"] is False
