"""Optional Aries help using static topics and shared, durable provider admission.

Older app versions still ask these. The chat is in assistant_chat.py and shares this router.
"""
import json
import logging
import os
from datetime import date
from enum import Enum
from http.client import HTTPException as HTTPTransportError
from typing import Annotated, Literal

import psycopg
from fastapi import APIRouter, HTTPException, Request
from pydantic import Field

from .assistant_cards import PRINTABLE, DraftIdea, Strict
from .assistant_chat import router as chat_router
from .assistant_provider import configured
from .auth import principal
from .designs import (
    OPENROUTER_URL,
    Post,
    ProviderLimitError,
    _default_post,
    configured_models,
    record_design_attempt,
    reserve_design_attempt,
)

__all__ = ["configured", "router"]
log = logging.getLogger(__name__)

TIMEOUT_S = 12.0


class AssistantRequest(Strict):
    message: Annotated[str, Field(min_length=1, max_length=500, pattern=PRINTABLE)]
    currency: Annotated[str, Field(pattern=r"^[A-Z]{3}$")]
    today: date


class NavigateIdea(Strict):
    kind: Literal["navigate"]
    target: Literal["invoices", "clients", "templates", "automation"]


class AnswerIdea(Strict):
    kind: Literal["answer"]
    text: Annotated[str, Field(min_length=1, max_length=600, pattern=PRINTABLE)]


class UnknownIdea(Strict):
    kind: Literal["unknown"]


Idea = Annotated[DraftIdea | NavigateIdea | AnswerIdea | UnknownIdea, Field(discriminator="kind")]


class _ModelReply(Strict):
    proposal: AnswerIdea


class AssistantReply(Strict):
    source: Literal["model"] = "model"
    proposal: Idea


class HelpTopic(Enum):
    DRAFT = "Explain how to start a new invoice in Vayad."
    TEMPLATES = "Explain how to preview an invoice template in Vayad."
    EXPORT = "Explain how to print an invoice or save it as a PDF in Vayad."


HELP_TOPICS: dict[str, HelpTopic] = {
    "how do i make an invoice?": HelpTopic.DRAFT,
    "how do i make a draft?": HelpTopic.DRAFT,  # installed apps still ask it this way
    "how do i preview a template?": HelpTopic.TEMPLATES,
    "how do i print an invoice?": HelpTopic.EXPORT,
    "how do i print a draft?": HelpTopic.EXPORT,
}

SYSTEM_PROMPT = """You are Aries, the help assistant for Vayad.
Return exactly {"proposal":{"kind":"answer","text":"..."}} with a short plain-text answer.
Answer only the generic help topic. Use the invoice editor for new invoices, the template collection
for previews, and the invoice preview's print dialog to print or save a PDF.
Use at most three sentences. Omit links, tax or legal advice, and customer or payment examples.
An invoice can be changed until it is sent. Say "invoice", never "draft" or "estimate".
Never claim an invoice has been created, issued, sent or paid."""


transport: Post = _default_post


def propose(topic: HelpTopic, *, key: str, models: tuple[str, ...],
            post: Post = _default_post) -> AssistantReply:
    if not models or models != configured_models(",".join(models)):
        raise ValueError("Assistant model configuration is outside the approved routing")
    payload = {
        "models": list(models),
        "provider": {"data_collection": "deny", "zdr": True},
        "temperature": 0.2,
        "max_tokens": 400,
        "response_format": {"type": "json_object"},
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": topic.value},
        ],
    }
    raw = post(OPENROUTER_URL, json.dumps(payload).encode(), {
        "Authorization": f"Bearer {key}", "Content-Type": "application/json", "X-Title": "Vayad"}, TIMEOUT_S)
    content = json.loads(raw)["choices"][0]["message"]["content"]
    if not isinstance(content, str):
        raise TypeError("Unexpected response shape")
    reply = _ModelReply.model_validate_json(content)
    return AssistantReply(proposal=reply.proposal)


router = APIRouter()
router.include_router(chat_router)


@router.post("/api/v1/assistant/propose", operation_id="proposeAssistantAction", responses={
    401: {"description": "A verified signed-in session is required"},
    429: {"description": "The AI service has reached its limit; use the on-device suggestions"},
    503: {"description": "The assistant is unavailable; use the on-device suggestions"},
})
def propose_action(body: AssistantRequest, request: Request) -> AssistantReply:
    """Propose one reviewable action. Nothing is created, sent or recorded by this call."""
    user = principal(request)
    if user is None:
        raise HTTPException(401, "Sign in to use the Aries assistant", headers={"WWW-Authenticate": "Bearer"})
    topic = HELP_TOPICS.get(body.message.strip().casefold())
    if topic is None or not configured():
        raise HTTPException(503, "Use the on-device Aries suggestion")

    key = os.environ["VAYAD_OPENROUTER_API_KEY"].strip()
    database_url = os.environ["VAYAD_DESIGN_QUOTA_DATABASE_URL"].strip()
    attempt = None
    succeeded = False
    try:
        models = configured_models(os.environ.get("VAYAD_OPENROUTER_MODELS", ""))
        _, attempt = reserve_design_attempt(database_url, user.subject, "help")
        if attempt is None:
            raise HTTPException(503, "Use the on-device Aries suggestion")
        result = propose(topic, key=key, models=models, post=transport)
        succeeded = True
        return result
    except ProviderLimitError:
        log.warning("assistant provider limit reached")
        raise HTTPException(429, "The AI service has reached its limit. Use the on-device suggestion.") from None
    except (psycopg.Error, OSError, HTTPTransportError, ValueError, TypeError, KeyError,
            IndexError, RecursionError) as exc:
        log.warning("assistant proposal unavailable", extra={"error_type": type(exc).__name__})
        raise HTTPException(503, "Use the on-device Aries suggestion") from None
    finally:
        if attempt is not None:
            record_design_attempt(database_url, attempt, succeeded=succeeded)
