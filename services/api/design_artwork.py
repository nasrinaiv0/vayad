"""AI-generated stationery artwork for premium invoice designs.

The image model paints only decoration (bands, foil, botanicals, marble) from the design's palette,
ornament, layout and business category. It never receives the business name, the logo, contacts,
clients or amounts, and the prompt forbids text and marks. The real logo is composited on top by
Vayad's own renderer, so the model cannot alter it.

The server keeps the top and bottom bands of the generated page, re-encodes them with Pillow
(proving they are real images and stripping metadata) and caps their combined size so a design with
artwork still fits the existing profile and draft storage limits.
"""
from __future__ import annotations

import base64
import binascii
import io
import json
import logging
import os
import re
from collections.abc import Callable
from contextlib import closing
from http.client import HTTPException as ProviderHTTPException
from http.client import HTTPSConnection
from urllib.parse import urlsplit

import psycopg
from fastapi import APIRouter, HTTPException, Request
from PIL import Image, UnidentifiedImageError
from .auth import principal
from .designs import (
    MAX_ARTWORK_CHARS,
    OPENROUTER_URL,
    Artwork,
    Category,
    TemplateSpec,
    record_design_attempt,
    reserve_design_attempt,
)
from .domain import StrictModel

log = logging.getLogger("vayad.design_artwork")

MAX_PROVIDER_BYTES = 12_000_000
MAX_SOURCE_PIXELS = 4096 * 4096
ARTWORK_TIMEOUT_S = 24.0
BAND_WIDTH = 1200
APPROVED_IMAGE_MODELS = ("google/gemini-2.5-flash-image",)
Post = Callable[[str, bytes, dict[str, str], float], bytes]


class ArtworkRequest(StrictModel):
    design: TemplateSpec
    category: Category


def _post(url: str, body: bytes, headers: dict[str, str], timeout: float) -> bytes:
    if url != OPENROUTER_URL:
        raise ValueError("Unexpected artwork provider destination")
    target = urlsplit(url)
    with closing(HTTPSConnection(target.netloc, timeout=timeout)) as connection:
        connection.request("POST", target.path, body=body, headers=headers)
        with connection.getresponse() as response:
            if response.status != 200:
                raise ValueError("Unexpected artwork provider status")
            data = response.read(MAX_PROVIDER_BYTES + 1)
            if len(data) > MAX_PROVIDER_BYTES:
                raise ValueError("Artwork provider response exceeds the size limit")
            return data


def prompt(design: TemplateSpec, category: str) -> str:
    """Describe decoration only. No business identity, no text, and a clean centre for Vayad's content."""
    p = design.palette
    return (
        "Create the background artwork for one premium, print-quality invoice page, viewed flat and edge to edge "
        "(portrait 2:3), like luxury stationery. "
        f"Style: {design.ornament} ornament, {design.layout} layout, for a {category} business. "
        f"Colours only from this palette: deep bands {p.primary} and {p.secondary}, foil {p.metal} to {p.metal_light}, "
        f"paper {p.paper}. "
        "Put all decoration in a rich top band (the top 24% of the page, mostly the deep band colours with foil "
        "accents, calm and slightly darker at the top-left so a logo can sit there) and a slimmer bottom band "
        f"(the bottom 12%). Everything between the bands must be plain, even {p.paper} paper. "
        "Absolutely no text, letters, numbers, words, logos, monograms, emblems, signatures, watermarks, QR codes, "
        "people, faces or hands. No tables, no lines for text, no mock-up, no desk, no shadows around the page."
    )


def _decode_image(content: object) -> bytes:
    """The first image in an OpenRouter chat completion, as raw bytes."""
    if not isinstance(content, dict):
        raise TypeError("Unexpected response shape")
    choices = content.get("choices")
    if not isinstance(choices, list) or not choices or not isinstance(choices[0], dict):
        raise TypeError("Unexpected response shape")
    message = choices[0].get("message")
    images = message.get("images") if isinstance(message, dict) else None
    first = images[0] if isinstance(images, list) and images else None
    url = first.get("image_url", {}).get("url") if isinstance(first, dict) else None
    match = re.fullmatch(r"data:image/(?:png|jpeg|webp);base64,([A-Za-z0-9+/\s]+=*)", url or "")
    if match is None:
        raise ValueError("The provider returned no usable image")
    try:
        return base64.b64decode(re.sub(r"\s", "", match.group(1)), validate=True)
    except (binascii.Error, ValueError) as exc:
        raise ValueError("The provider returned an invalid image") from exc


def _webp(band: Image.Image, quality: int) -> str:
    out = io.BytesIO()
    band.save(out, "WEBP", quality=quality, method=6)
    return "data:image/webp;base64," + base64.b64encode(out.getvalue()).decode()


def bands(raw: bytes) -> Artwork:
    """Crop the header and footer bands, re-encode them as WebP and fit them in the size budget."""
    Image.MAX_IMAGE_PIXELS = MAX_SOURCE_PIXELS
    try:
        with Image.open(io.BytesIO(raw)) as source:
            if source.format not in ("PNG", "JPEG", "WEBP"):
                raise ValueError("Unsupported artwork format")
            width, height = source.size
            if width < 512 or height < 512 or width * height > MAX_SOURCE_PIXELS:
                raise ValueError("Artwork dimensions are outside the accepted range")
            page = source.convert("RGB")
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError) as exc:
        raise ValueError("The provider returned an unreadable image") from exc
    width, height = page.size
    scale = BAND_WIDTH / width
    header = page.crop((0, 0, width, round(height * 0.24))).resize((BAND_WIDTH, max(1, round(height * 0.24 * scale))), Image.LANCZOS)
    footer = page.crop((0, round(height * 0.88), width, height)).resize((BAND_WIDTH, max(1, round(height * 0.12 * scale))), Image.LANCZOS)
    for quality in (82, 74, 66, 58, 50):
        artwork = (_webp(header, quality), _webp(footer, quality))
        if sum(len(part) for part in artwork) <= MAX_ARTWORK_CHARS:
            return Artwork(header=artwork[0], footer=artwork[1])
    raise ValueError("Artwork could not be compressed into the storage budget")


def generate_artwork(design: TemplateSpec, category: str, *, key: str, model: str, post: Post = _post) -> Artwork:
    if model not in APPROVED_IMAGE_MODELS:
        raise ValueError("Artwork model configuration is outside the approved routing")
    payload = {
        "model": model,
        "modalities": ["image", "text"],
        "image_config": {"aspect_ratio": "2:3"},
        "provider": {"data_collection": "deny"},
        "messages": [{"role": "user", "content": prompt(design, category)}],
    }
    raw = post(OPENROUTER_URL, json.dumps(payload).encode(), {
        "Authorization": f"Bearer {key}", "Content-Type": "application/json", "X-Title": "Vayad"}, ARTWORK_TIMEOUT_S)
    return bands(_decode_image(json.loads(raw)))


router = APIRouter()


@router.post("/api/v1/designs/artwork", operation_id="generateDesignArtwork", responses={
    403: {"description": "Premium artwork needs a plan that includes premium designs"},
    429: {"description": "Generation limit reached for this hour"},
    502: {"description": "The image service returned no usable artwork"},
    503: {"description": "Artwork generation is not configured"},
})
def design_artwork(body: ArtworkRequest, request: Request) -> Artwork:
    """Paint premium stationery bands for a design. Only decoration is sent to the image model."""
    user = principal(request)
    if user is None or not user.premium:
        raise HTTPException(403, "Active premium subscription required for AI artwork")
    settings = os.environ
    key = settings.get("VAYAD_OPENROUTER_API_KEY", "")
    model = settings.get("VAYAD_OPENROUTER_IMAGE_MODEL", "").strip()
    database_url = settings.get("VAYAD_DESIGN_QUOTA_DATABASE_URL", "").strip()
    if settings.get("VAYAD_DESIGN_GENERATION_ENABLED") != "1" or not key or not model or not database_url:
        raise HTTPException(503, "Artwork generation is not configured")
    try:
        reservation, attempt = reserve_design_attempt(database_url, user.subject)
    except (psycopg.Error, OSError, ValueError) as exc:
        log.warning("artwork quota unavailable (%s)", type(exc).__name__)
        raise HTTPException(503, "Artwork generation is unavailable") from None
    if attempt is None:
        if reservation == "account_limit":
            raise HTTPException(429, "Generation limit reached for this hour")
        raise HTTPException(503, "Artwork generation is unavailable")
    succeeded = False
    try:
        # The transport is looked up at call time so tests can replace it without a network.
        artwork = generate_artwork(body.design.model_copy(update={"artwork": None}), body.category,
                                   key=key, model=model, post=_post)
        succeeded = True
        return artwork
    except (OSError, ProviderHTTPException, ValueError, TypeError, KeyError, IndexError, json.JSONDecodeError) as exc:
        log.warning("artwork generation failed", extra={"error_type": type(exc).__name__})
        raise HTTPException(502, "The image service returned no usable artwork") from None
    finally:
        record_design_attempt(database_url, attempt, succeeded=succeeded)
