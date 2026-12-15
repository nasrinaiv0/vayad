import base64
import io
import json
from unittest.mock import Mock

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from pydantic import ValidationError

from services.api import auth, design_artwork, designs
from services.api.designs import BUILT_IN, MAX_ARTWORK_CHARS, Artwork, TemplateSpec
from services.api.draft_snapshots import MAX_LOGO_CHARS, PNG_PREFIX, DraftPresentation
from services.api.main import app

DESIGN = BUILT_IN["emerald"]
ENV = {"VAYAD_DESIGN_GENERATION_ENABLED": "1", "VAYAD_OPENROUTER_API_KEY": "sk-test",
       "VAYAD_OPENROUTER_IMAGE_MODEL": "google/gemini-2.5-flash-image",
       "VAYAD_DESIGN_QUOTA_DATABASE_URL": "postgresql://vayad_design_api@db.example/vayad"}


def page_png(width: int = 1024, height: int = 1536) -> bytes:
    """A stationery-like page: deep green top band, paper middle, green bottom band."""
    image = Image.new("RGB", (width, height), (251, 249, 243))
    image.paste((15, 61, 46), (0, 0, width, int(height * 0.24)))
    image.paste((23, 87, 63), (0, int(height * 0.88), width, height))
    out = io.BytesIO()
    image.save(out, "PNG")
    return out.getvalue()


def completion(raw: bytes, mime: str = "image/png") -> bytes:
    url = f"data:{mime};base64," + base64.b64encode(raw).decode()
    return json.dumps({"choices": [{"message": {"role": "assistant", "content": "",
                                                "images": [{"type": "image_url", "image_url": {"url": url}}]}}]}).encode()


def decode(data_url: str) -> Image.Image:
    return Image.open(io.BytesIO(base64.b64decode(data_url.split(",", 1)[1])))


def principal(premium: bool) -> auth.VerifiedPrincipal:
    return auth.VerifiedPrincipal(subject="11111111-1111-4111-8111-111111111111",
                                  workspace="personal:11111111-1111-4111-8111-111111111111", premium=premium,
                                  role="owner", session_id="22222222-2222-4222-8222-222222222222", assurance="aal1")


def test_the_prompt_describes_decoration_only_and_never_the_business() -> None:
    text = design_artwork.prompt(DESIGN, "consulting")
    assert DESIGN.palette.primary in text and DESIGN.palette.metal in text
    assert "no text" in text and "logos" in text and "plain" in text
    # Nothing identifying is available to the prompt: the design carries palette and style only.
    assert set(DESIGN.model_dump()) >= {"palette", "ornament", "layout"}


def test_bands_are_cropped_re_encoded_and_within_budget() -> None:
    artwork = design_artwork.bands(page_png())
    header, footer = decode(artwork.header), decode(artwork.footer)
    assert header.format == footer.format == "WEBP"
    assert header.width == footer.width == design_artwork.BAND_WIDTH
    assert header.height > footer.height
    r, g, b = header.convert("RGB").resize((1, 1)).getpixel((0, 0))
    assert (r, g, b) != (251, 249, 243) and g > r and g > b  # the deep green band, not paper
    assert artwork.chars() <= MAX_ARTWORK_CHARS


@pytest.mark.parametrize("raw", [b"not an image", b"GIF89a" + b"\0" * 64])
def test_unreadable_or_unexpected_images_are_refused(raw: bytes) -> None:
    with pytest.raises(ValueError):
        design_artwork.bands(raw)


def test_tiny_images_and_missing_images_are_refused() -> None:
    with pytest.raises(ValueError):
        design_artwork.bands(page_png(200, 300))
    with pytest.raises(ValueError):
        design_artwork._decode_image({"choices": [{"message": {"content": "sorry"}}]})


def test_only_the_approved_image_model_is_called() -> None:
    post = Mock(return_value=completion(page_png()))
    with pytest.raises(ValueError):
        design_artwork.generate_artwork(DESIGN, "creative", key="k", model="some/other-model", post=post)
    post.assert_not_called()
    design_artwork.generate_artwork(DESIGN, "creative", key="k", model="google/gemini-2.5-flash-image", post=post)
    url, body, headers, timeout = post.call_args.args
    payload = json.loads(body)
    assert url == designs.OPENROUTER_URL and payload["modalities"] == ["image", "text"]
    assert payload["provider"] == {"data_collection": "deny"} and timeout == design_artwork.ARTWORK_TIMEOUT_S
    assert "logo" not in json.dumps(payload["messages"]).lower().replace("logos", "").replace("a logo can", "")


@pytest.fixture
def client(monkeypatch: pytest.MonkeyPatch) -> TestClient:
    for name, value in ENV.items():
        monkeypatch.setenv(name, value)
    return TestClient(app, base_url="https://localhost")


BODY = {"design": json.loads(DESIGN.model_dump_json()), "category": "hospitality"}


def test_artwork_needs_a_plan_that_includes_premium_designs(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    post = Mock()
    monkeypatch.setattr(design_artwork, "_post", post)
    assert client.post("/api/v1/designs/artwork", json=BODY).status_code == 403
    monkeypatch.setattr(design_artwork, "principal", lambda _r: principal(premium=False))
    assert client.post("/api/v1/designs/artwork", json=BODY).status_code == 403
    post.assert_not_called()


def test_artwork_is_unavailable_until_configured(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(design_artwork, "principal", lambda _r: principal(premium=True))
    monkeypatch.delenv("VAYAD_OPENROUTER_IMAGE_MODEL")
    assert client.post("/api/v1/designs/artwork", json=BODY).status_code == 503


def test_a_premium_plan_gets_artwork_within_quota(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    from uuid import UUID
    attempt = UUID("33333333-3333-4333-8333-333333333333")
    monkeypatch.setattr(design_artwork, "principal", lambda _r: principal(premium=True))
    reserve = Mock(return_value=("allowed", attempt))
    record = Mock()
    monkeypatch.setattr(design_artwork, "reserve_design_attempt", reserve)
    monkeypatch.setattr(design_artwork, "record_design_attempt", record)
    monkeypatch.setattr(design_artwork, "_post", Mock(return_value=completion(page_png())))
    response = client.post("/api/v1/designs/artwork", json=BODY)
    assert response.status_code == 200
    artwork = Artwork.model_validate(response.json())
    assert decode(artwork.header).width == design_artwork.BAND_WIDTH
    record.assert_called_once_with(ENV["VAYAD_DESIGN_QUOTA_DATABASE_URL"], attempt, succeeded=True)

    # A bad provider answer is a 502 and the attempt is recorded as failed.
    monkeypatch.setattr(design_artwork, "_post", Mock(return_value=b'{"choices": []}'))
    assert client.post("/api/v1/designs/artwork", json=BODY).status_code == 502
    assert record.call_args.kwargs == {"succeeded": False}

    # The hourly limit is a 429 and the provider is not called.
    post = Mock()
    monkeypatch.setattr(design_artwork, "_post", post)
    reserve.return_value = ("account_limit", None)
    assert client.post("/api/v1/designs/artwork", json=BODY).status_code == 429
    post.assert_not_called()


def test_text_models_cannot_supply_artwork() -> None:
    artwork = design_artwork.bands(page_png())
    smuggled = json.loads(DESIGN.model_dump_json()) | {"artwork": json.loads(artwork.model_dump_json())}
    reply = {"choices": [{"message": {"content": json.dumps({"designs": [smuggled]})}}]}
    out = designs.openrouter_designs(designs.DesignBrief(use="business", category="legal", count=1), key="k",
                                     post=Mock(return_value=json.dumps(reply).encode()))
    assert out[0].artwork is None


def png_logo(noise: bool) -> str:
    import os as _os
    image = Image.frombytes("RGBA", (256, 256), _os.urandom(256 * 256 * 4)) if noise else Image.new("RGBA", (64, 64), (15, 61, 46, 255))
    out = io.BytesIO()
    image.save(out, "PNG")
    return PNG_PREFIX + base64.b64encode(out.getvalue()).decode()


def test_the_logo_and_artwork_share_one_image_budget() -> None:
    band = "data:image/webp;base64," + "A" * 40_000
    design = TemplateSpec.model_validate(json.loads(DESIGN.model_dump_json()) | {"artwork": {"header": band, "footer": band}})
    DraftPresentation(design=design, logo_png=png_logo(noise=False))
    big = png_logo(noise=True)
    assert len(big) <= MAX_LOGO_CHARS < len(big) + design.artwork.chars()
    DraftPresentation(logo_png=big)  # the logo alone is fine
    with pytest.raises(ValidationError):
        DraftPresentation(design=design, logo_png=big)
