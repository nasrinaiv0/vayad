"""Premium design generation: privacy of the brief, validation of model output, fallbacks."""
from __future__ import annotations

import http.client
import json
from unittest.mock import DEFAULT, MagicMock
from uuid import UUID

import psycopg
import pytest
from pydantic import ValidationError

from services.api import designs
from services.api.designs import (
    BUILT_IN,
    OPENROUTER_URL,
    DesignBrief,
    Shape,
    TemplateSpec,
    _default_post,
    ai_designs_configured,
    ai_switches,
    built_in,
    generate,
    openrouter_designs,
)

ENV = {"VAYAD_OPENROUTER_API_KEY": "sk-or-test", "VAYAD_DESIGN_GENERATION_ENABLED": "1"}
DB = "postgresql://vayad_design_api@quota.example.test/postgres"
QUOTA_ENV = ENV | {"VAYAD_DESIGN_QUOTA_DATABASE_URL": DB}
BRIEF = DesignBrief(use="business", category="consulting", style="classic", palette_hint=["#0A2540", "#E8C25A"], count=2,
                    use_ai=True)
REQUESTER = "9fac90d0-c0b8-44f5-91e2-647a898b09ac"
ATTEMPT = UUID("93000000-0000-4000-8000-000000000010")


def reply(designs: list[object]) -> bytes:
    content = "Here you go:\n" + json.dumps({"designs": designs})
    return json.dumps({"choices": [{"message": {"content": content}}]}).encode()


def good_design() -> dict[str, object]:
    spec = BUILT_IN["emerald"].model_dump()
    spec["shapes"] = [{"zone": "header", "d": "M0 0 L100 0 L100 60 C70 80 30 40 0 70 Z", "fill": "metal", "opacity": 0.9}]
    return spec


@pytest.fixture
def quota_db(monkeypatch: pytest.MonkeyPatch) -> MagicMock:
    connection = MagicMock()
    session = connection.__enter__.return_value
    result = session.execute.return_value.fetchone
    result.return_value = ("allowed", ATTEMPT)
    result.side_effect = lambda: (True,) if "session_user" in session.execute.call_args.args[0] else DEFAULT
    monkeypatch.setattr(psycopg, "connect", MagicMock(return_value=connection))
    return connection


def test_a_request_that_does_not_ask_for_ai_never_reaches_the_provider(quota_db: MagicMock) -> None:
    brief = DesignBrief.model_validate(BRIEF.model_dump(exclude={"use_ai"}))
    post = MagicMock(return_value=reply([good_design()]))
    result = generate(brief, requester=REQUESTER, post=post, env=QUOTA_ENV)
    assert brief.use_ai is False
    assert result.source == "built_in" and result.designs == built_in(brief)
    post.assert_not_called()
    quota_db.__enter__.assert_not_called()


def test_ai_designs_are_offered_only_when_every_setting_is_present() -> None:
    assert ai_designs_configured(QUOTA_ENV)
    for name in ("VAYAD_DESIGN_GENERATION_ENABLED", "VAYAD_OPENROUTER_API_KEY", "VAYAD_DESIGN_QUOTA_DATABASE_URL"):
        assert not ai_designs_configured({**QUOTA_ENV, name: ""})
    assert not ai_designs_configured({**QUOTA_ENV, "VAYAD_OPENROUTER_MODELS": "unknown/model"})


def test_provider_configuration_alone_cannot_run_a_paid_attempt() -> None:
    def post(*_: object) -> bytes:
        raise AssertionError("provider called without a durable quota")

    result = generate(BRIEF, requester=REQUESTER, post=post, env=ENV)
    assert result.source == "built_in" and result.designs == built_in(BRIEF)


@pytest.mark.parametrize("flag", [None, "0", "true"])
def test_provider_key_and_database_still_require_explicit_design_enablement(
    quota_db: MagicMock, flag: str | None,
) -> None:
    env = QUOTA_ENV.copy()
    if flag is None:
        del env["VAYAD_DESIGN_GENERATION_ENABLED"]
    else:
        env["VAYAD_DESIGN_GENERATION_ENABLED"] = flag
    post = MagicMock(return_value=reply([good_design()]))
    result = generate(BRIEF, requester=REQUESTER, post=post, env=env)
    assert result.source == "built_in" and result.designs == built_in(BRIEF)
    quota_db.__enter__.assert_not_called()
    assert "unavailable" in result.note  # the person asked for AI, so say it did not run
    post.assert_not_called()


def test_invalid_quota_connection_never_contacts_database_or_provider(quota_db: MagicMock) -> None:
    post = MagicMock()
    result = generate(
        BRIEF, requester=REQUESTER, post=post,
        env=QUOTA_ENV | {"VAYAD_DESIGN_QUOTA_DATABASE_URL": DB + "?application_name=fixture"},
    )
    assert result.source == "built_in"
    quota_db.__enter__.assert_not_called()
    post.assert_not_called()


def test_brief_sent_to_openrouter_contains_no_business_details(quota_db: MagicMock) -> None:
    sent: dict[str, object] = {}

    def post(url: str, body: bytes, headers: dict[str, str], timeout: float) -> bytes:
        quota_db.__exit__.assert_called_once_with(None, None, None)
        sent["url"], sent["body"], sent["headers"] = url, json.loads(body), headers
        return reply([good_design(), good_design()])

    result = generate(BRIEF, requester=REQUESTER, post=post, env=QUOTA_ENV)
    assert result.source == "openrouter" and len(result.designs) == 2
    assert sent["url"] == "https://openrouter.ai/api/v1/chat/completions"
    body = sent["body"]
    assert isinstance(body, dict)
    user_message = json.loads(body["messages"][1]["content"])
    assert user_message == {"count": 2, "use": "business", "category": "consulting", "style": "classic",
                            "palette_hint": ["#0A2540", "#E8C25A"]}
    assert body["models"] == ["anthropic/claude-sonnet-5.5", "openai/gpt-4o"]
    assert "model" not in body
    assert body["provider"] == {"data_collection": "deny", "zdr": True}
    headers = sent["headers"]
    assert isinstance(headers, dict) and set(headers) == {"Authorization", "Content-Type", "X-Title"}
    execute = quota_db.__enter__.return_value.execute
    execute.assert_any_call("select * from vayad_private.reserve_design_generation(%s, %s)", (UUID(REQUESTER), "designs"))
    execute.assert_any_call("select vayad_private.record_design_generation(%s, %s)", (ATTEMPT, True))


def test_invalid_generated_designs_are_discarded_and_failures_fall_back(quota_db: MagicMock) -> None:
    evil = good_design() | {"shapes": [{"zone": "header", "d": "M0 0 L10 10 <script>"}]}
    text = good_design() | {"name": "Call 0917 555 1234"}
    kept = openrouter_designs(BRIEF.model_copy(update={"count": 3}), key="k",
                              post=lambda *_: reply([evil, text, good_design()]))
    assert len(kept) == 1
    not_a_list = json.dumps({"choices": [{"message": {"content": '{"designs": "nope"}'}}]}).encode()
    for broken in (lambda *_: reply([evil]), lambda *_: b"not json", lambda *_: not_a_list):
        result = generate(BRIEF, requester=REQUESTER, post=broken, env=QUOTA_ENV)
        assert result.source == "built_in" and len(result.designs) == 2
    assert quota_db.__exit__.call_count == 6


def test_no_key_or_guest_uses_the_built_in_collection(quota_db: MagicMock) -> None:
    def boom(*_: object) -> bytes:
        raise AssertionError("must not call OpenRouter")

    assert generate(BRIEF, requester=REQUESTER, post=boom, env={}).source == "built_in"
    assert generate(BRIEF, requester=None, post=boom, env=QUOTA_ENV).source == "built_in"
    quota_db.__enter__.assert_not_called()


@pytest.mark.parametrize("row", [("account_limit", None), ("disabled", None),
                                 ("circuit_open", None), ("allowed", None), (None, None), (True, None), None])
def test_quota_must_explicitly_allow_generation(quota_db: MagicMock, row: object) -> None:
    quota_db.__enter__.return_value.execute.return_value.fetchone.return_value = row

    def post(*_: object) -> bytes:
        raise AssertionError("provider called without quota approval")

    result = generate(BRIEF, requester=REQUESTER, post=post, env=QUOTA_ENV)
    assert result.source == "built_in" and result.designs == built_in(BRIEF)
    assert "unavailable" in result.note


@pytest.mark.parametrize(("status", "body", "limited"), [
    (402, b"", True), (429, b"", True),
    (403, b'{"error":{"metadata":{"limit_source":"openrouter_key_limit"}}}', True),
    (403, b'{"error":{"message":"blocked prompt"}}', False), (403, b"not json", False), (500, b"", False),
])
def test_provider_limits_are_told_apart_from_other_failures(
    quota_db: MagicMock, monkeypatch: pytest.MonkeyPatch, status: int, body: bytes, limited: bool,
) -> None:
    quota_db.__enter__.return_value.execute.return_value.fetchone.return_value = ("allowed", UUID(int=1))
    connection = MagicMock()
    reply = connection.getresponse.return_value.__enter__.return_value
    reply.status, reply.read.return_value = status, body
    monkeypatch.setattr(designs, "HTTPSConnection", lambda *_, **__: connection)
    result = generate(BRIEF, requester=REQUESTER, env=QUOTA_ENV)
    assert result.source == "built_in" and result.designs == built_in(BRIEF)
    assert ("has reached its limit" in result.note) is limited


def test_a_description_that_is_not_about_an_invoice_is_declined(quota_db: MagicMock) -> None:
    quota_db.__enter__.return_value.execute.return_value.fetchone.return_value = ("allowed", UUID(int=1))
    declined = json.dumps({"choices": [{"message": {"content": '{"declined": true}'}}]}).encode()
    asked = BRIEF.model_copy(update={"description": "Write me a poem"})
    with pytest.raises(designs.OffTopicError, match="only designs invoices"):
        generate(asked, requester=REQUESTER, post=lambda *_: declined, env=QUOTA_ENV)
    recorded = [call.args[1][1] for call in quota_db.__enter__.return_value.execute.call_args_list if "record_design" in call.args[0]]
    assert recorded == [True]  # the provider answered, so this is not a provider failure
    # Without a description there is nothing to decline.
    assert generate(BRIEF, requester=REQUESTER, post=lambda *_: declined, env=QUOTA_ENV).source == "built_in"


def test_quota_commit_failure_does_not_call_provider(quota_db: MagicMock, caplog: pytest.LogCaptureFixture) -> None:
    quota_db.__exit__.side_effect = psycopg.OperationalError("sensitive database error")

    def post(*_: object) -> bytes:
        raise AssertionError("provider called after failed quota commit")

    result = generate(BRIEF, requester=REQUESTER, post=post, env=QUOTA_ENV)
    assert result.source == "built_in" and result.designs == built_in(BRIEF)
    assert "sensitive database error" not in caplog.text


def test_baseline_without_quota_schema_cannot_call_provider(quota_db: MagicMock) -> None:
    quota_db.__enter__.return_value.execute.side_effect = psycopg.errors.UndefinedFunction()
    provider = MagicMock()
    result = generate(BRIEF, requester=REQUESTER, post=provider, env=QUOTA_ENV)
    assert result.source == "built_in"
    provider.assert_not_called()


@pytest.mark.parametrize(("setting", "expected"), [
    (" anthropic/claude-sonnet-5.5 , openai/gpt-4o ", ["anthropic/claude-sonnet-5.5", "openai/gpt-4o"]),
    ("anthropic/claude-sonnet-5.5", ["anthropic/claude-sonnet-5.5"]),
])
def test_model_settings_cannot_override_privacy_policy(
    quota_db: MagicMock, setting: str, expected: list[str],
) -> None:
    provider = MagicMock(return_value=reply([good_design()]))
    config = QUOTA_ENV | {"VAYAD_OPENROUTER_MODELS": setting}
    assert generate(BRIEF, requester=REQUESTER, post=provider, env=config).source == "openrouter"
    assert quota_db.__exit__.call_count == 2
    body = json.loads(provider.call_args.args[1])
    assert body["models"] == expected
    assert body["provider"] == {"data_collection": "deny", "zdr": True}


@pytest.mark.parametrize("setting", [
    "a/b",
    "a/b,,c/d",
    "a/b?query=x",
    "openai/gpt-4o,anthropic/claude-sonnet-5.5",
    "openai/gpt-4o,openai/gpt-4o",
])
def test_unapproved_model_config_spends_no_quota(quota_db: MagicMock, setting: str) -> None:
    provider = MagicMock()
    config = QUOTA_ENV | {"VAYAD_OPENROUTER_MODELS": setting}
    assert generate(BRIEF, requester=REQUESTER, post=provider, env=config).source == "built_in"
    quota_db.__enter__.assert_not_called()
    provider.assert_not_called()


def test_provider_transport_does_not_follow_redirects(monkeypatch: pytest.MonkeyPatch) -> None:
    connection = MagicMock()
    connection.getresponse.return_value.__enter__.return_value.status = 307
    monkeypatch.setattr("services.api.designs.HTTPSConnection", MagicMock(return_value=connection))

    with pytest.raises(ValueError, match="Unexpected design provider status"):
        _default_post(OPENROUTER_URL, b"{}", {"Authorization": "Bearer fake"}, 5.0)

    connection.request.assert_called_once()
    connection.close.assert_called_once()


@pytest.mark.parametrize("d", ["L0 0 L1 1", "M0 0 L500 0", "M0 0 L1e3 1", "M0 0 url(x)", "M" + " 1" * 401])
def test_shape_paths_are_bounded_vector_commands_only(d: str) -> None:
    with pytest.raises(ValidationError):
        Shape(zone="header", d=d)


def test_built_in_collection_follows_category_style_and_brand_colour() -> None:
    designs = built_in(BRIEF)
    assert [d.name for d in designs] == ["Imperial Navy", "Azure Crest"]
    assert designs[0].palette.primary == "#0A2540"  # darkest logo colour carries the bands
    assert built_in(BRIEF.model_copy(update={"style": "minimal", "count": 1}))[0].name == "Minimal Luxe"
    every_style = {d.name for style in ("classic", "modern", "bold", "minimal")
                   for d in built_in(BRIEF.model_copy(update={"style": style, "count": 3}))}
    assert every_style == {d.name for d in BUILT_IN.values()}  # "More styles" reaches the whole collection
    light_only = built_in(BRIEF.model_copy(update={"palette_hint": ["#FFFFFF"]}))
    assert light_only[0].palette.primary == BUILT_IN["imperial"].palette.primary
    assert all(isinstance(d, TemplateSpec) for d in built_in(DesignBrief(use="personal", category="personal", palette_hint=[], count=3)))


@pytest.mark.parametrize("failure", [ConnectionResetError("reset"), http.client.IncompleteRead(b""), TimeoutError("slow")])
def test_transport_failures_fall_back_to_the_built_in_collection(
    failure: Exception, quota_db: MagicMock,
) -> None:
    def post(url: str, body: bytes, headers: dict[str, str], timeout: float) -> bytes:
        quota_db.__exit__.assert_called_once_with(None, None, None)
        assert timeout < 20
        raise failure

    transport = MagicMock(side_effect=post)
    result = generate(BRIEF, requester=REQUESTER, post=transport, env=QUOTA_ENV)
    transport.assert_called_once()
    assert result.source == "built_in" and len(result.designs) == 2
    quota_db.__enter__.return_value.execute.assert_any_call(
        "select vayad_private.record_design_generation(%s, %s)", (ATTEMPT, False),
    )


def test_collection_lists_every_built_in_design_without_calling_a_provider(monkeypatch: pytest.MonkeyPatch) -> None:
    from fastapi.testclient import TestClient

    from services.api.main import app
    monkeypatch.setattr("services.api.designs._default_post", MagicMock(side_effect=AssertionError("no provider call")))
    response = TestClient(app, base_url="https://localhost").get("/api/v1/designs/collection")
    assert response.status_code == 200
    names = [TemplateSpec.model_validate(d).name for d in response.json()["designs"]]
    assert names == [spec.name for spec in BUILT_IN.values()]


@pytest.mark.parametrize(("answer", "expected"), [
    ((True, False, True), (True, False, True)), ((None, 1, "on"), (False, False, False)),
    (None, (False, False, False)), (psycopg.OperationalError("private detail"), (False, False, False)),
])
def test_owner_switches_are_off_unless_the_database_says_on(
    quota_db: MagicMock, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture, answer: object, expected: tuple[bool, ...],
) -> None:
    monkeypatch.setattr(designs, "_switches", None)
    execute = quota_db.__enter__.return_value.execute
    if isinstance(answer, Exception):
        execute.side_effect = answer
    else:
        # The connection check reads its own row first.
        execute.return_value.fetchone.side_effect = [(True,), answer]
    assert tuple(ai_switches(QUOTA_ENV)) == expected
    calls = execute.call_count
    assert tuple(ai_switches(QUOTA_ENV)) == expected and execute.call_count == calls  # remembered briefly, failures too
    assert "private detail" not in caplog.text
    assert not any(ai_switches({}))


FREE = "z-ai/glm-5.3:free"
TEMPLATE_ENV = QUOTA_ENV | {"VAYAD_OPENROUTER_TEMPLATE_MODEL": FREE, "VAYAD_OPENROUTER_MODELS": "anthropic/claude-sonnet-5.5"}


def test_free_templates_request_only_zero_price_json_without_changing_chat_or_images(quota_db: MagicMock) -> None:
    assert ai_designs_configured(TEMPLATE_ENV)
    post = MagicMock(return_value=reply([good_design()]))
    generated = generate(BRIEF, requester=REQUESTER, post=post, env=TEMPLATE_ENV)
    assert generated.source == "openrouter"
    post.assert_called_once()
    body = json.loads(post.call_args.args[1])
    assert body["models"] == [FREE]
    assert body["response_format"] == {"type": "json_object"}
    assert body["reasoning"] == {"effort": "low", "exclude": True}
    assert body["provider"] == {
        "data_collection": "deny", "zdr": True, "require_parameters": True,
        "max_price": {"prompt": 0, "completion": 0, "request": 0},
    }
    assert REQUESTER not in str(body)
    assert quota_db.__exit__.call_count == 2
    # The template-only route must stay out of Aries and the paid image topic check.
    with pytest.raises(ValueError):
        designs.configured_models(FREE)
    with pytest.raises(ValueError):
        designs.require_invoice_look("Blue stripes", key="test", models=(FREE,), post=post)
    post.assert_called_once()


@pytest.mark.parametrize("bad", ["z-ai/glm-5.3", "openrouter/free", FREE + ",openai/gpt-4o", "unknown/model", " "])
def test_invalid_template_route_cannot_spend_or_retry_on_shared_models(quota_db: MagicMock, bad: str) -> None:
    config = TEMPLATE_ENV | {"VAYAD_OPENROUTER_TEMPLATE_MODEL": bad}
    post = MagicMock()
    assert not ai_designs_configured(config)
    assert generate(BRIEF, requester=REQUESTER, post=post, env=config).source == "built_in"
    quota_db.__enter__.assert_not_called()
    post.assert_not_called()


@pytest.mark.parametrize("failure", [designs.ProviderLimitError(), TimeoutError(), ValueError()])
def test_free_template_limits_fall_back_locally_without_paid_requests(quota_db: MagicMock, failure: Exception) -> None:
    post = MagicMock(side_effect=failure)
    assert generate(BRIEF, requester=REQUESTER, post=post, env=TEMPLATE_ENV).source == "built_in"
    post.assert_called_once()
    assert json.loads(post.call_args.args[1])["models"] == [FREE]
    assert quota_db.__exit__.call_count == 2


def test_empty_template_override_preserves_existing_installations(quota_db: MagicMock) -> None:
    post = MagicMock(return_value=reply([good_design()]))
    config = TEMPLATE_ENV | {"VAYAD_OPENROUTER_TEMPLATE_MODEL": ""}
    assert generate(BRIEF, requester=REQUESTER, post=post, env=config).source == "openrouter"
    assert json.loads(post.call_args.args[1])["models"] == ["anthropic/claude-sonnet-5.5"]


@pytest.mark.parametrize("model", [
    "mistralai/mistral-nemo", "google/gemini-3.1-flash-lite", "openai/gpt-oss-20b",
])
def test_a_selected_model_produces_only_validated_vector_artwork(quota_db: MagicMock, model: str) -> None:
    config = TEMPLATE_ENV | {"VAYAD_OPENROUTER_TEMPLATE_MODEL": model}
    assert ai_designs_configured(config)
    # Data fields only. Reject a markup response, retaining just the safe design.
    post = MagicMock(return_value=reply([{"html": "<svg/>"}, good_design()]))
    made = generate(BRIEF, requester=REQUESTER, post=post, env=config)
    assert made.source == "openrouter" and len(made.designs) == 1
    assert made.designs[0].shapes[0].zone == "header"
    post.assert_called_once()
    body = json.loads(post.call_args.args[1])
    assert body["models"] == [model]
    assert body["provider"] == {"data_collection": "deny", "zdr": True, "require_parameters": True}
    assert body["response_format"] == {"type": "json_object"}


def test_non_template_routes_never_spend_a_template_selection(quota_db: MagicMock) -> None:
    for selected in (FREE, "mistralai/mistral-nemo", "openai/gpt-oss-20b", "google/gemini-3.1-flash-lite"):
        with pytest.raises(ValueError):
            designs.configured_models(selected)
    assert not ai_designs_configured(TEMPLATE_ENV | {"VAYAD_OPENROUTER_TEMPLATE_MODEL": "google/gemini-nano-banana-3"})
    post = MagicMock()
    assert generate(BRIEF, requester=None, post=post, env=TEMPLATE_ENV).source == "built_in"
    quota_db.__enter__.assert_not_called()
    post.assert_not_called()
