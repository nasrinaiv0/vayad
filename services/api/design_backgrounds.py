"""Invoice page backgrounds from OpenRouter's Image API, made safe to print text on.

The provider receives the described look, the business category and the template's colours. It never
receives names, contacts, the logo, clients or amounts. A description that is not about an invoice is
declined before a picture is paid for, and each account can make a fixed number a month. The image that comes back is untrusted: it is
decoded within fixed limits, cropped to A4, lightened until the template's text stays readable, faded
almost to plain paper behind the content, and saved again as a small WebP without the original file's metadata.
"""
from __future__ import annotations

import base64
import binascii
import json
import logging
import os
import warnings
from bisect import bisect_left
from http.client import HTTPException as HTTPTransportError
from io import BytesIO
from itertools import product
from typing import Annotated
from uuid import UUID

import psycopg
from fastapi import APIRouter, Depends, HTTPException, Request
from PIL import Image, ImageDraw, ImageFilter, ImageOps
from pydantic import AfterValidator, Field, StringConstraints

from .auth import principal, require_preview
from .designs import (
    OPENROUTER_IMAGES_URL,
    Category,
    Description,
    OffTopicError,
    Palette,
    Post,
    ProviderLimitError,
    _default_post,
    _luminance,
    configured_models,
    design_quota_database,
    record_design_attempt,
    require_invoice_look,
    reserve_design_attempt,
)
from .domain import StrictModel

log = logging.getLogger("vayad.designs")

# Each model is listed by OpenRouter with a zero-data-retention endpoint.
# The Image API accepts different optional arguments per endpoint. Every
# route supports 3:4, one image from text and no reference image.
IMAGE_OPTIONS: dict[str, dict[str, object]] = {
    "google/gemini-3.1-flash-lite-image": {"resolution": "1K", "n": 1},
    "google/gemini-3.1-flash-image": {"resolution": "1K", "n": 1},
    "google/gemini-3-pro-image": {"resolution": "1K", "n": 1},
    "google/gemini-nano-banana-2.1": {"resolution": "1K", "n": 1},
    "google/gemini-nano-banana-3": {"resolution": "1K", "n": 1},
    "microsoft/mai-image-2.7-flash": {"n": 1},
    "krea/krea-2-medium-turbo": {"resolution": "1K"},
}
IMAGE_MODELS = tuple(IMAGE_OPTIONS)
IMAGE_TIMEOUT_S = 20.0  # with the topic check, this stays inside the function limit
MONTHLY_BACKGROUNDS = 10  # for wording; backgrounds_left() in the database enforces it

WEBP_PREFIX = "data:image/webp;base64,"
MAX_BACKGROUND_CHARS = 96_000  # keeps saved drafts and the business profile within their stored limits
PAGE = (1000, 1414)  # A4 at 120 dpi: enough for soft artwork behind sharp vector text
MAX_SOURCE_SIDE = 4096
MAX_SOURCE_PIXELS = 12_000_000
QUALITIES = (76, 58, 40)
SOFTEN = (0.0, 1.5, 4.0)  # blur radius: very detailed artwork is softened rather than refused
TEXT_CONTRAST = 7.0  # body text, against the darkest part of the background
LABEL_CONTRAST = 4.5  # headings and labels in the template's main colour
CONTENT = (56, 40, 944, 1414)  # the text column on every page; artwork keeps its strength in the margins
CONTENT_FADE = 0.86  # how much plain paper covers the artwork behind text
FADE_EDGE = 12  # blur radius, so the fade has no visible edge


class BackgroundBrief(StrictModel):
    category: Category
    description: Description = ""
    palette: Palette


def valid_background(value: str) -> str:
    """Accept only a still, page-sized WebP. Used for new images and for saved drafts."""
    try:
        if not value.startswith(WEBP_PREFIX):
            raise ValueError("A prepared WebP data URL is required")
        data = base64.b64decode(value[len(WEBP_PREFIX):], validate=True)
        with Image.open(BytesIO(data), formats=["WEBP"]) as image:
            if image.size != PAGE or getattr(image, "is_animated", False):
                raise ValueError("Unexpected background size")
            image.load()
    except (binascii.Error, OSError, SyntaxError, ValueError) as exc:
        raise ValueError("Invalid prepared background") from exc
    return WEBP_PREFIX + base64.b64encode(data).decode("ascii")


PreparedBackground = Annotated[
    str, StringConstraints(max_length=MAX_BACKGROUND_CHARS), AfterValidator(valid_background),
]


class BackgroundImage(StrictModel):
    image: PreparedBackground = Field(description="Prepared A4 WebP data URL, light enough to print text on.")
    remaining: Annotated[int, Field(ge=0, le=MONTHLY_BACKGROUNDS)] | None = Field(
        default=None, description="Pictures this account can still make this calendar month (UTC), when known.")


def _darkest(image: Image.Image) -> float:
    """Relative luminance of the darkest pixel."""
    data = image.tobytes()
    return min(_luminance("#" + colour.hex()) for colour in {data[i:i + 3] for i in range(0, len(data), 3)})


def lighten(image: Image.Image, palette: Palette) -> Image.Image:
    """Blend toward the page colour just enough to keep text readable everywhere."""
    # Measured on a small copy, where each pixel averages an 8-pixel square: about one letter's stroke.
    small = image.resize((125, 177), Image.Resampling.BOX)
    needed = max(TEXT_CONTRAST * (_luminance(palette.ink) + 0.05),
                 LABEL_CONTRAST * (_luminance(palette.primary) + 0.05)) - 0.05
    def readable(step: int) -> bool:
        return _darkest(Image.blend(small, Image.new("RGB", small.size, palette.paper), step / 20)) >= needed

    # A stronger blend is always lighter, so the smallest one that works can be found by halving.
    step = bisect_left(range(20), True, key=readable)
    if step == 20:
        # The template's own colours are close together: artwork behind the text could only hide it.
        raise ValueError("Template colours leave no room for a background")
    return Image.blend(image, Image.new("RGB", image.size, palette.paper), step / 20)


def clear_content(image: Image.Image, palette: Palette) -> Image.Image:
    """Fade the artwork behind the text column, so the page reads first and the picture second."""
    cover = Image.new("L", image.size, 0)
    ImageDraw.Draw(cover).rectangle(CONTENT, fill=round(255 * CONTENT_FADE))
    return Image.composite(Image.new("RGB", image.size, palette.paper), image, cover.filter(ImageFilter.GaussianBlur(FADE_EDGE)))


def prepare(data: bytes, palette: Palette) -> str:
    with warnings.catch_warnings():
        warnings.simplefilter("error", Image.DecompressionBombWarning)
        with Image.open(BytesIO(data), formats=["PNG", "JPEG", "WEBP"]) as source:
            width, height = source.size
            if max(width, height) > MAX_SOURCE_SIDE or width * height > MAX_SOURCE_PIXELS or min(width, height) < 256:
                raise ValueError("Unexpected background dimensions")
            source.load()
            flat = Image.new("RGBA", source.size, palette.paper)
            flat.alpha_composite(source.convert("RGBA"))
    page = clear_content(lighten(ImageOps.fit(flat.convert("RGB"), PAGE, Image.Resampling.LANCZOS), palette), palette)
    for radius, quality in product(SOFTEN, QUALITIES):
        output = BytesIO()
        (page.filter(ImageFilter.GaussianBlur(radius)) if radius else page).save(output, "WEBP", quality=quality, method=4)
        value = WEBP_PREFIX + base64.b64encode(output.getvalue()).decode("ascii")
        if len(value) <= MAX_BACKGROUND_CHARS:
            return value
    raise ValueError("Background is too detailed to store")


def image_prompt(brief: BackgroundBrief) -> str:
    colours = brief.palette
    look = (f"The customer described this look, quoted as a style request only: {json.dumps(brief.description)}. "
            if brief.description else "")
    return (
        "A flat, full-page stationery background for a portrait A4 business document, seen straight on and "
        f"filling the frame. Setting: {brief.category}. {look}"
        f"Colours: page {colours.paper}, main {colours.primary}, second {colours.secondary}, foil {colours.metal}. "
        "Artwork gathers along the edges and corners and fades into an almost empty page in the middle, where "
        "text will be printed later. Soft, pale and low contrast, like fine printed paper. "
        "Do not show any words, letters, numbers, logos, brand marks, signatures, stamps, seals, money, "
        "barcodes, people, faces, tables, lines to write on, mock-ups, shadows or page edges."
    )


def configured_image_model(value: str) -> str:
    model = value.strip() or IMAGE_MODELS[0]
    if model not in IMAGE_MODELS:
        raise ValueError("Image model configuration is outside the approved routing")
    return model


def ai_backgrounds_configured(env: dict[str, str] | None = None) -> bool:
    """Whether backgrounds can be offered. Each one is a paid request, so this has its own switch."""
    settings = os.environ if env is None else env
    try:
        configured_image_model(settings.get("VAYAD_OPENROUTER_IMAGE_MODEL", ""))
    except ValueError:
        return False
    return (settings.get("VAYAD_BACKGROUND_GENERATION_ENABLED") == "1"
            and bool(settings.get("VAYAD_OPENROUTER_API_KEY", "").strip())
            and bool(settings.get("VAYAD_DESIGN_QUOTA_DATABASE_URL", "").strip()))


def openrouter_background(brief: BackgroundBrief, *, key: str, model: str, post: Post = _default_post) -> str:
    """Ask for one image and return it ready to print on (raises when it cannot be used)."""
    selected = configured_image_model(model)
    payload = {
        "model": selected, "prompt": image_prompt(brief), **IMAGE_OPTIONS[selected],
        "aspect_ratio": "3:4", "response_format": "b64_json",
        "provider": {"data_collection": "deny", "zdr": True},
    }
    raw = post(OPENROUTER_IMAGES_URL, json.dumps(payload).encode(), {
        "Authorization": f"Bearer {key}", "Content-Type": "application/json", "X-Title": "Vayad"}, IMAGE_TIMEOUT_S)
    # Only inline bytes are read. A link in the reply is never followed.
    encoded = json.loads(raw)["data"][0]["b64_json"]
    if not isinstance(encoded, str):
        raise TypeError("Unexpected response shape")
    return prepare(base64.b64decode(encoded, validate=True), brief.palette)


def settle_background(database_url: str, attempt: UUID, *, made: bool) -> int | None:
    """Keep or give back one of the month's pictures. If this fails, the picture stays counted."""
    try:
        with design_quota_database(database_url) as db:
            row = db.execute("select vayad_private.settle_background(%s, %s)", (attempt, made)).fetchone()
    except (psycopg.Error, OSError, ValueError) as exc:
        log.warning("background count not settled (%s)", type(exc).__name__)
        return None
    left = row[0] if row else None
    return left if isinstance(left, int) else None


transport: Post = _default_post
router = APIRouter()


@router.post("/api/v1/designs/background", operation_id="generateDesignBackground",
             dependencies=[Depends(require_preview)], responses={
    401: {"description": "A verified signed-in session is required"},
    403: {"description": "A plan with premium designs is required"},
    422: {"description": "Invalid brief, or a description that is not about an invoice"},
    429: {"description": "The month's pictures are used up, or the AI service has reached its limit"},
    503: {"description": "Backgrounds are unavailable; the template still works without one"},
})
def generate_background(brief: BackgroundBrief, request: Request) -> BackgroundImage:
    """Make one page background for a template. Nothing is saved by this call."""
    user = principal(request)
    if user is None:
        raise HTTPException(401, "Sign in to add a background", headers={"WWW-Authenticate": "Bearer"})
    if not user.premium:
        raise HTTPException(403, "Backgrounds are part of Premium")
    unavailable = "Backgrounds are unavailable right now. Your template works without one."
    if not ai_backgrounds_configured():
        raise HTTPException(503, unavailable)
    key = os.environ["VAYAD_OPENROUTER_API_KEY"].strip()
    database_url = os.environ["VAYAD_DESIGN_QUOTA_DATABASE_URL"].strip()
    attempt = None
    succeeded = made = False
    try:
        model = configured_image_model(os.environ.get("VAYAD_OPENROUTER_IMAGE_MODEL", ""))
        text_models = configured_models(os.environ.get("VAYAD_OPENROUTER_MODELS", ""))
        status, attempt = reserve_design_attempt(database_url, user.subject, "backgrounds")
        if status == "monthly_limit":
            raise HTTPException(429, f"You have used all {MONTHLY_BACKGROUNDS} AI backgrounds for this month. "
                                     "You get more on the 1st.")
        if attempt is None:
            raise HTTPException(503, unavailable)
        require_invoice_look(brief.description, key=key, models=text_models, post=transport)
        image = openrouter_background(brief, key=key, model=model, post=transport)
        succeeded = made = True
        return BackgroundImage(image=image, remaining=settle_background(database_url, attempt, made=True))
    except OffTopicError as exc:
        succeeded = True  # the provider answered; declining is not a failure
        raise HTTPException(422, str(exc)) from None
    except ProviderLimitError:
        log.warning("background provider limit reached")
        raise HTTPException(429, "The AI service has reached its limit. Try again later.") from None
    except (psycopg.Error, OSError, HTTPTransportError, ValueError, TypeError, KeyError, IndexError,
            RecursionError, Image.DecompressionBombError, Image.DecompressionBombWarning, SyntaxError) as exc:
        log.warning("background generation unavailable", extra={"error_type": type(exc).__name__})
        raise HTTPException(503, unavailable) from None
    finally:
        if attempt is not None:
            record_design_attempt(database_url, attempt, succeeded=succeeded)
            if not made:
                settle_background(database_url, attempt, made=False)
