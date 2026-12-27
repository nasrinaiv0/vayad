"""AI page backgrounds: what is sent, what is accepted back, and text that stays readable."""
from __future__ import annotations

import base64
import json
from io import BytesIO
from types import SimpleNamespace
from unittest.mock import DEFAULT, MagicMock
from uuid import UUID

import psycopg
import pytest
from fastapi.testclient import TestClient
from PIL import Image
from pydantic import ValidationError

from services.api import design_backgrounds, designs, main
from services.api.auth import require_preview
from services.api.design_backgrounds import (
    IMAGE_MODELS,
    MAX_BACKGROUND_CHARS,
    PAGE,
    WEBP_PREFIX,
    BackgroundBrief,
    ai_backgrounds_configured,
    openrouter_background,
    prepare,
    valid_background,
)
from services.api.designs import (
    BUILT_IN,
    OPENROUTER_IMAGES_URL,
    OPENROUTER_URL,
    DesignBrief,
    Palette,
    ProviderLimitError,
    openrouter_designs,
)
from services.api.draft_snapshots import DraftPresentation

PALETTE = BUILT_IN["emerald"].palette
ENV = {
    "VAYAD_BACKGROUND_GENERATION_ENABLED": "1", "VAYAD_OPENROUTER_API_KEY": "sk-or-test",
    "VAYAD_DESIGN_QUOTA_DATABASE_URL": "postgresql://vayad_design_api@quota.example.test/postgres",
}
USER = "9fac90d0-c0b8-44f5-91e2-647a898b09ac"
BODY = {"category": "wellness", "description": "Sage leaves with thin gold lines", "palette": PALETTE.model_dump()}


def picture(size: tuple[int, int] = (896, 1200), colour: str = "#123524", kind: str = "PNG") -> bytes:
    """Dark artwork with bright noise: the hardest case for readable text."""
    image = Image.effect_noise(size, 90).convert("RGB")
    image.paste(colour, (0, 0, size[0], size[1] // 3))
    output = BytesIO()
    image.save(output, kind)
    return output.getvalue()


def answer(data: bytes) -> bytes:
    return json.dumps({"data": [{"b64_json": base64.b64encode(data).decode()}]}).encode()


def opened(value: str) -> Image.Image:
    return Image.open(BytesIO(base64.b64decode(value.removeprefix(WEBP_PREFIX)))).convert("RGB")


def test_only_the_look_and_colours_are_sent_with_zero_retention() -> None:
    post = MagicMock(return_value=answer(picture()))
    openrouter_background(BackgroundBrief.model_validate(BODY), key="sk-or-test", model=IMAGE_MODELS[0], post=post)
    url, body, headers, timeout = post.call_args.args
    sent = json.loads(body)
    assert url == OPENROUTER_IMAGES_URL and headers["Authorization"] == "Bearer sk-or-test" and timeout < 30
    assert sent["provider"] == {"data_collection": "deny", "zdr": True}
    assert sent["n"] == 1 and sent["model"] == IMAGE_MODELS[0]
    assert set(sent) == {"model", "prompt", "n", "aspect_ratio", "resolution", "response_format", "provider"}
    assert "Sage leaves with thin gold lines" in sent["prompt"] and PALETTE.primary in sent["prompt"]


@pytest.mark.parametrize("name", sorted(BUILT_IN))
def test_every_template_keeps_its_text_readable_on_dark_artwork(name: str) -> None:
    palette = BUILT_IN[name].palette
    value = prepare(picture(), palette)
    assert len(value) <= MAX_BACKGROUND_CHARS and valid_background(value) == value
    page = opened(value)
    assert page.size == PAGE
    darkest = design_backgrounds._darkest(page.resize((125, 177), Image.Resampling.BOX))
    # Saving as WebP can shift a shade slightly, so allow a small margin below the target.
    assert (darkest + 0.05) / (designs._luminance(palette.ink) + 0.05) >= 6.7
    assert (darkest + 0.05) / (designs._luminance(palette.primary) + 0.05) >= 4.3


def test_pale_artwork_keeps_its_colour_in_the_margins_and_metadata_is_dropped() -> None:
    source = Image.new("RGB", (900, 1200), "#F6F1E4")
    exif = Image.Exif()
    exif[0x010E] = "private note"
    output = BytesIO()
    source.save(output, "JPEG", quality=95, exif=exif)
    value = prepare(output.getvalue(), PALETTE)
    assert all(abs(a - b) <= 3 for a, b in zip(opened(value).getpixel((12, 700)), (0xF6, 0xF1, 0xE4), strict=True))  # type: ignore[arg-type]
    assert b"private note" not in base64.b64decode(value.removeprefix(WEBP_PREFIX))


def test_colours_without_room_for_a_background_are_refused() -> None:
    flat = Palette.model_validate(PALETTE.model_dump() | {"paper": "#888888", "ink": "#777777"})
    with pytest.raises(ValueError, match="no room"):
        prepare(picture(), flat)


@pytest.mark.parametrize("data", [
    b"", b"<svg xmlns='http://www.w3.org/2000/svg'/>", picture((128, 128)), picture((5000, 300)),
    picture(kind="GIF"), picture()[:4000],
])
def test_unusable_provider_images_are_refused(data: bytes) -> None:
    with pytest.raises((ValueError, OSError, SyntaxError)):
        prepare(data, PALETTE)


@pytest.mark.parametrize("reply", [
    {"data": [{"url": "https://images.example.test/a.png"}]}, {"data": []}, {"data": [{"b64_json": 4}]}, {},
])
def test_links_and_unexpected_replies_are_never_followed(reply: object) -> None:
    post = MagicMock(return_value=json.dumps(reply).encode())
    with pytest.raises((ValueError, TypeError, KeyError, IndexError)):
        openrouter_background(BackgroundBrief.model_validate(BODY), key="k", model=IMAGE_MODELS[0], post=post)
    post.assert_called_once()


@pytest.mark.parametrize("text", [
    "for ana@example.test", "like https://example.test", "www.example.test", "call +63 917 123 4567", "a\x00b", "x" * 241,
])
def test_descriptions_with_private_details_are_refused(text: str) -> None:
    for model, body in ((BackgroundBrief, BODY), (DesignBrief, {"use": "business", "category": "wellness"})):
        with pytest.raises(ValidationError):
            model.model_validate({**body, "description": text})


def test_the_description_reaches_the_template_model_only_when_written() -> None:
    content = json.dumps({"designs": [BUILT_IN["emerald"].model_dump()]})
    post = MagicMock(return_value=json.dumps({"choices": [{"message": {"content": content}}]}).encode())
    brief = DesignBrief(use="business", category="wellness", palette_hint=[], use_ai=True)
    for description in ("", "Art deco,  navy and\ngold"):
        openrouter_designs(brief.model_copy(update={"description": designs.look_only(description)}), key="k", post=post)
        sent = json.loads(json.loads(post.call_args.args[1])["messages"][1]["content"])
        assert sent.get("description") == ("Art deco, navy and gold" if description else None)


def test_a_saved_background_needs_a_design_and_shares_the_logo_allowance(monkeypatch: pytest.MonkeyPatch) -> None:
    value = prepare(picture(), PALETTE)
    saved = DraftPresentation.model_validate({"design": BUILT_IN["emerald"].model_dump(), "background": value})
    assert saved.background == value
    assert "background" not in DraftPresentation(sender_label="Studio").model_dump()
    with pytest.raises(ValidationError, match="belongs to a premium design"):
        DraftPresentation.model_validate({"background": value})
    monkeypatch.setattr("services.api.draft_snapshots.MAX_IMAGE_CHARS", len(value) - 1)
    with pytest.raises(ValidationError, match="too large together"):
        DraftPresentation.model_validate({"design": BUILT_IN["emerald"].model_dump(), "background": value})


@pytest.mark.parametrize("value", [
    "", "data:image/png;base64,AAAA", WEBP_PREFIX + "!!!!", WEBP_PREFIX + base64.b64encode(picture(kind="PNG")).decode(),
    WEBP_PREFIX + base64.b64encode(picture((400, 400), kind="WEBP")).decode(),
])
def test_other_images_cannot_be_saved_as_a_background(value: str) -> None:
    with pytest.raises(ValueError, match="Invalid prepared background"):
        valid_background(value)


def test_backgrounds_stay_off_until_every_setting_is_present() -> None:
    assert ai_backgrounds_configured(ENV)
    for name in ENV:
        assert not ai_backgrounds_configured({**ENV, name: ""})
    assert not ai_backgrounds_configured({**ENV, "VAYAD_OPENROUTER_IMAGE_MODEL": "unknown/model"})


class Setup:
    def __init__(self, monkeypatch: pytest.MonkeyPatch) -> None:
        connection = MagicMock()
        self.session = connection.__enter__.return_value
        self.quota = self.session.execute.return_value.fetchone
        self.quota.return_value = ("allowed", UUID("93000000-0000-4000-8000-000000000010"))
        self.quota.side_effect = lambda: (True,) if "session_user" in self.session.execute.call_args.args[0] else DEFAULT
        self.topic: object = {"invoice": True}
        self.image: bytes | Exception = answer(picture())
        self.post = MagicMock(side_effect=self.reply)
        self.user: SimpleNamespace | None = SimpleNamespace(subject=USER, premium=True)
        monkeypatch.setattr(psycopg, "connect", MagicMock(return_value=connection))
        monkeypatch.setattr(design_backgrounds, "transport", self.post)
        monkeypatch.setattr(design_backgrounds, "principal", lambda _: self.user)
        for name, value in ENV.items():
            monkeypatch.setenv(name, value)
        main.app.dependency_overrides[require_preview] = lambda: None

    def reply(self, url: str, *_: object) -> bytes:
        if url == OPENROUTER_URL:
            if isinstance(self.topic, Exception):
                raise self.topic
            return json.dumps({"choices": [{"message": {"content": json.dumps(self.topic)}}]}).encode()
        if isinstance(self.image, Exception):
            raise self.image
        return self.image

    def pictures(self) -> int:
        """Paid image requests, not the text check before them."""
        return sum(call.args[0] == OPENROUTER_IMAGES_URL for call in self.post.call_args_list)

    def ask(self, **changes: object) -> tuple[int, dict[str, object]]:
        response = TestClient(main.app, base_url="https://localhost").post("/api/v1/designs/background", json=BODY | changes)
        return response.status_code, response.json()

    def outcomes(self) -> list[bool]:
        return [call.args[1][1] for call in self.session.execute.call_args_list if "record_design" in call.args[0]]

    def settled(self) -> list[bool]:
        return [call.args[1][1] for call in self.session.execute.call_args_list if "settle_background" in call.args[0]]


@pytest.fixture
def setup(monkeypatch: pytest.MonkeyPatch) -> object:
    state = Setup(monkeypatch)
    yield state
    main.app.dependency_overrides.pop(require_preview, None)


def test_a_premium_account_gets_one_prepared_background(setup: Setup) -> None:
    status, body = setup.ask()
    assert status == 200 and valid_background(str(body["image"]))
    assert setup.pictures() == 1
    assert setup.outcomes() == [True] and setup.settled() == [True]


def test_a_request_that_is_not_about_an_invoice_is_declined_before_a_picture_is_paid_for(setup: Setup) -> None:
    setup.topic = {"invoice": False}
    status, body = setup.ask(description="A cat riding a skateboard")
    assert status == 422 and body["detail"] == designs.OFF_TOPIC
    assert setup.pictures() == 0 and setup.settled() == [False]
    assert setup.outcomes() == [True]  # a refusal must not pause the feature for everyone


@pytest.mark.parametrize("topic", [{}, {"invoice": "yes"}, {"invoice": True, "note": "x"}, [], TimeoutError()])
def test_without_a_clear_yes_no_picture_is_made(setup: Setup, topic: object) -> None:
    setup.topic = topic
    assert setup.ask()[0] == 503
    assert setup.pictures() == 0 and setup.settled() == [False]


def test_the_topic_check_sends_only_the_description_and_is_skipped_without_one(setup: Setup) -> None:
    setup.ask()
    url, sent, _, timeout = setup.post.call_args_list[0].args
    message = json.loads(sent)
    assert url == OPENROUTER_URL and message["provider"] == {"data_collection": "deny", "zdr": True}
    assert json.loads(message["messages"][1]["content"]) == {"description": BODY["description"]}
    assert timeout + design_backgrounds.IMAGE_TIMEOUT_S <= 25
    setup.post.reset_mock()
    assert setup.ask(description="")[0] == 200
    setup.post.assert_called_once()


def test_the_monthly_allowance_stops_the_request_before_any_paid_call(setup: Setup) -> None:
    setup.quota.return_value = ("monthly_limit", None)
    status, body = setup.ask()
    assert status == 429 and body["detail"] == "You have used all 10 AI backgrounds for this month. You get more on the 1st."
    setup.post.assert_not_called()
    assert design_backgrounds.MONTHLY_BACKGROUNDS == 10


def test_the_reply_says_how_many_pictures_are_left(setup: Setup) -> None:
    def row() -> object:
        sql = setup.session.execute.call_args.args[0]
        return (7,) if "settle" in sql else (True,) if "session_user" in sql else DEFAULT
    setup.quota.side_effect = row
    assert setup.ask()[1]["remaining"] == 7


def test_provider_limit_is_reported_as_the_providers(setup: Setup) -> None:
    setup.image = ProviderLimitError("private provider detail")
    status, body = setup.ask()
    assert status == 429 and body["detail"] == "The AI service has reached its limit. Try again later."
    assert setup.outcomes() == [False] and setup.settled() == [False]


def test_no_paid_request_without_a_session_plan_quota_or_switch(setup: Setup, monkeypatch: pytest.MonkeyPatch) -> None:
    for reason in ("disabled", "circuit_open"):
        setup.quota.return_value = (reason, None)
        assert setup.ask()[0] == 503
    monkeypatch.setenv("VAYAD_BACKGROUND_GENERATION_ENABLED", "0")
    assert setup.ask()[0] == 503
    setup.user = SimpleNamespace(subject=USER, premium=False)
    assert setup.ask()[0] == 403
    setup.user = None
    assert setup.ask()[0] == 401
    setup.post.assert_not_called()


@pytest.mark.parametrize("failure", [TimeoutError(), ValueError("status"), psycopg.OperationalError()])
def test_provider_failures_are_recorded_without_leaking_details(setup: Setup, failure: Exception) -> None:
    setup.image = failure
    status, body = setup.ask()
    assert status == 503 and body["detail"] == "Backgrounds are unavailable right now. Your template works without one."
    assert setup.outcomes() == [False]


def test_artwork_fades_behind_the_content_and_stays_in_the_margins() -> None:
    palette = PALETTE
    output = BytesIO()
    Image.new("RGB", (900, 1273), palette.metal).save(output, "PNG")
    page = opened(prepare(output.getvalue(), palette)).convert("RGB")
    paper = bytes.fromhex(palette.paper[1:])
    def distance(x: int, y: int) -> int:
        return sum(abs(a - b) for a, b in zip(page.crop((x, y, x + 1, y + 1)).tobytes(), paper, strict=True))
    margin = distance(12, 700)
    assert margin > 40
    # The first and last columns of the table are as quiet as the middle of the page.
    for x, y in ((90, 120), (500, 700), (910, 700), (910, 1230), (90, 1230)):
        assert distance(x, y) < margin * 0.25, (x, y)


@pytest.mark.parametrize(("model", "size", "count"), [
    ("google/gemini-3.1-flash-lite-image", True, True),
    ("google/gemini-3.1-flash-image", True, True),
    ("google/gemini-3-pro-image", True, True),
    ("google/gemini-nano-banana-2.1", True, True),
    ("google/gemini-nano-banana-3", True, True),
    ("microsoft/mai-image-2.7-flash", False, True),
    ("krea/krea-2-medium-turbo", True, False),
])
def test_artwork_uses_one_compatible_image_request(model: str, size: bool, count: bool) -> None:
    assert ai_backgrounds_configured(ENV | {"VAYAD_OPENROUTER_IMAGE_MODEL": model})
    post = MagicMock(return_value=answer(picture()))
    result = openrouter_background(BackgroundBrief.model_validate(BODY), key="test", model=model, post=post)
    post.assert_called_once()
    assert post.call_args.args[0] == OPENROUTER_IMAGES_URL
    body = json.loads(post.call_args.args[1])
    assert body["model"] == model and body["aspect_ratio"] == "3:4"
    assert body["provider"] == {"data_collection": "deny", "zdr": True}
    assert body["response_format"] == "b64_json"
    assert body.get("resolution") == ("1K" if size else None)
    assert body.get("n") == (1 if count else None)
    assert opened(result).size == PAGE
    assert valid_background(result) == result


def test_an_image_failure_never_retries_with_another_paid_model() -> None:
    post = MagicMock(side_effect=TimeoutError())
    with pytest.raises(TimeoutError):
        openrouter_background(BackgroundBrief.model_validate(BODY), key="test", model="google/gemini-nano-banana-3", post=post)
    post.assert_called_once()
    with pytest.raises(ValueError):
        openrouter_background(BackgroundBrief.model_validate(BODY), key="test", model="z-ai/glm-5.3:free", post=post)
    post.assert_called_once()
