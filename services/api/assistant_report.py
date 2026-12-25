"""Report an answer from AI. The words, the reason and a note reach the owner of Vayad, and no AI provider.

This works while AI is switched off, because the answer that is wrong is already on the person's screen.
"""
from __future__ import annotations

import logging
import os
from typing import Annotated, Literal
from uuid import UUID

import psycopg
from fastapi import APIRouter, HTTPException, Request
from pydantic import Field, StringConstraints

from .assistant_cards import PRINTABLE, Strict
from .auth import principal
from .designs import design_quota_database

log = logging.getLogger("vayad.assistant")
router = APIRouter()


class AiReport(Strict):
    feature: Literal["chat", "terms", "design", "background"]
    reason: Literal["offensive", "unsafe", "wrong", "other"]
    note: Annotated[str, StringConstraints(strip_whitespace=True, max_length=300, pattern=PRINTABLE)] = ""
    answer: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4000, pattern=PRINTABLE),
                      Field(description="What Aries wrote, as the person sees it")]


class ReportSaved(Strict):
    saved: Literal[True]


@router.post("/api/v1/assistant/report", operation_id="reportAiAnswer", responses={
    401: {"description": "A verified signed-in session is required"},
    429: {"description": "Too many reports in one day"},
    503: {"description": "The report was not saved"},
})
def report(body: AiReport, request: Request) -> ReportSaved:
    user = principal(request)
    if user is None:
        raise HTTPException(401, "Sign in to report an answer", headers={"WWW-Authenticate": "Bearer"})
    try:
        with design_quota_database(os.environ.get("VAYAD_DESIGN_QUOTA_DATABASE_URL", "").strip()) as db:
            row = db.execute("select vayad_private.report_ai_answer(%s, %s, %s, %s, %s)",
                             (UUID(user.subject), body.feature, body.reason, body.note, body.answer)).fetchone()
    except (psycopg.Error, OSError, ValueError) as exc:
        log.warning("AI report not saved (%s)", type(exc).__name__)
        raise HTTPException(503, "Your report wasn’t saved. Try again later.") from None
    if row == ("limit",):
        raise HTTPException(429, "You sent 20 reports today. Try again tomorrow.")
    return ReportSaved(saved=True)
