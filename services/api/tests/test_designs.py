"""Premium design generation: privacy of the brief, validation of model output, fallbacks."""
from __future__ import annotations

import http.client
import json

import pytest
from pydantic import ValidationError

from services.api.designs import (
    BUILT_IN,
    DesignBrief,
    Shape,
    TemplateSpec,
    built_in,
    generate,
    openrouter_designs,
)

ENV = {"VAYAD_OPENROUTER_API_KEY": "sk-or-test"}
BRIEF = DesignBrief(use="business", category="consulting", style="classic", palette_hint=["#0A2540", "#E8C25A"], count=2)


def reply(designs: list[object]) -> bytes:
    content = "Here you go:\n" + json.dumps({"designs": designs})
    return json.dumps({"choices": [{"message": {"content": content}}]}).encode()


def good_design() -> dict[str, object]:
    spec = BUILT_IN["emerald"].model_dump()
    spec["shapes"] = [{"zone": "header", "d": "M0 0 L100 0 L100 60 C70 80 30 40 0 70 Z", "fill": "metal", "opacity": 0.9}]
    return spec


def test_brief_sent_to_openrouter_contains_no_business_details() -> None:
    sent: dict[str, object] = {}

    def post(url: str, body: bytes, headers: dict[str, str], timeout: float) -> bytes:
        sent["url"], sent["body"], sent["headers"] = url, json.loads(body), headers
        return reply([good_design(), good_design()])

    result = generate(BRIEF, requester="user-1", post=post, env=ENV, now=1.0)
    assert result.source == "openrouter" and len(result.designs) == 2
    assert sent["url"] == "https://openrouter.ai/api/v1/chat/completions"
    body = sent["body"]
    assert isinstance(body, dict)
    user_message = json.loads(body["messages"][1]["content"])
    assert user_message == {"count": 2, "use": "business", "category": "consulting", "style": "classic",
                            "palette_hint": ["#0A2540", "#E8C25A"]}
    headers = sent["headers"]
    assert isinstance(headers, dict) and set(headers) == {"Authorization", "Content-Type", "X-Title"}
    # Owner policy: Claude Sonnet 5.5 first, GPT-4o as fallback, and only providers that neither
    # retain prompts (zero data retention) nor collect them for training.
    assert body["models"] == ["anthropic/claude-sonnet-5.5", "openai/gpt-4o"]
    assert "model" not in body
    assert body["provider"] == {"data_collection": "deny", "zdr": True}


def test_model_list_is_configurable_but_privacy_routing_is_not() -> None:
    sent: dict[str, object] = {}

    def post(url: str, body: bytes, headers: dict[str, str], timeout: float) -> bytes:
        sent["body"] = json.loads(body)
        return reply([good_design(), good_design()])

    env = ENV | {"VAYAD_OPENROUTER_MODELS": " openai/gpt-4o , anthropic/claude-sonnet-5.5 "}
    assert generate(BRIEF, requester="user-models", post=post, env=env, now=1.0).source == "openrouter"
    body = sent["body"]
    assert isinstance(body, dict)
    assert body["models"] == ["openai/gpt-4o", "anthropic/claude-sonnet-5.5"]
    assert body["provider"] == {"data_collection": "deny", "zdr": True}


@pytest.mark.parametrize("value", ["", "gpt-4o", "openai/gpt-4o?x=1", "a/b,c/d,e/f,g/h"])
def test_invalid_model_lists_fall_back_to_the_defaults(value: str) -> None:
    sent: dict[str, object] = {}

    def post(url: str, body: bytes, headers: dict[str, str], timeout: float) -> bytes:
        sent["body"] = json.loads(body)
        return reply([good_design(), good_design()])

    generate(BRIEF, requester=f"user-invalid-{len(value)}", post=post, env=ENV | {"VAYAD_OPENROUTER_MODELS": value}, now=1.0)
    body = sent["body"]
    assert isinstance(body, dict) and body["models"] == ["anthropic/claude-sonnet-5.5", "openai/gpt-4o"]


def test_invalid_generated_designs_are_discarded_and_failures_fall_back() -> None:
    evil = good_design() | {"shapes": [{"zone": "header", "d": "M0 0 L10 10 <script>"}]}
    text = good_design() | {"name": "Call 0917 555 1234"}
    kept = openrouter_designs(BRIEF.model_copy(update={"count": 3}), key="k", models=("m/one",),
                              post=lambda *_: reply([evil, text, good_design()]))
    assert len(kept) == 1
    not_a_list = json.dumps({"choices": [{"message": {"content": '{"designs": "nope"}'}}]}).encode()
    for broken in (lambda *_: reply([evil]), lambda *_: b"not json", lambda *_: not_a_list):
        result = generate(BRIEF, requester="user-2", post=broken, env=ENV, now=1.0)
        assert result.source == "built_in" and len(result.designs) == 2


def test_no_key_or_guest_or_rate_limit_uses_the_built_in_collection() -> None:
    def boom(*_: object) -> bytes:
        raise AssertionError("must not call OpenRouter")

    assert generate(BRIEF, requester="user-3", post=boom, env={}).source == "built_in"
    assert generate(BRIEF, requester=None, post=boom, env=ENV).source == "built_in"
    calls = [generate(BRIEF, requester="busy", post=lambda *_: reply([good_design()]), env=ENV, now=10.0).source
             for _ in range(7)]
    assert calls[:6] == ["openrouter"] * 6 and calls[6] == "built_in"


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
def test_transport_failures_fall_back_to_the_built_in_collection(failure: Exception) -> None:
    def post(url: str, body: bytes, headers: dict[str, str], timeout: float) -> bytes:
        assert timeout < 30, "must give up before the API function's maxDuration"
        raise failure

    result = generate(BRIEF, requester=f"user-{type(failure).__name__}", post=post, env=ENV, now=1.0)
    assert result.source == "built_in" and len(result.designs) == 2
