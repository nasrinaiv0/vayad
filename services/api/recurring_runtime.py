"""Authenticated scheduler entry point for the existing recurring draft transaction."""
import hmac
import logging
import os
import re

import psycopg
from fastapi import APIRouter, HTTPException, Request

from .database import set_worker_role, validate_database_url, verify_worker_login
from .domain import StrictModel

router = APIRouter(prefix="/api/v1/automation/internal")
log = logging.getLogger(__name__)


class RecurringRunResult(StrictModel):
    drafts_created: int


def run_due_drafts(database_url: str) -> int:
    validate_database_url(database_url)
    # Require TLS with hostname verification even if the configured URL asks for less.
    with psycopg.connect(database_url, sslmode="verify-full", sslrootcert="system",
                         gssencmode="disable", connect_timeout=5, prepare_threshold=None,
                         application_name="vayad-recurring-scheduler") as db:
        db.execute("set local statement_timeout = '8s'")
        db.execute("set local lock_timeout = '3s'")
        verify_worker_login(db, "vayad_recurring_runner")
        set_worker_role(db, "vayad_recurring_runner")
        result = db.execute("select vayad_private.run_recurring_drafts_now()").fetchone()
        if result is None or type(result[0]) is not int or not 0 <= result[0] <= 50:
            raise psycopg.DatabaseError("Invalid recurring draft runner result")
        return result[0]


@router.get("/recurring-drafts", include_in_schema=False)
def recurring_drafts(request: Request) -> RecurringRunResult:
    if os.getenv("VAYAD_RECURRING_DRAFTS_ENABLED") != "1":
        raise HTTPException(503, "Recurring draft runner is unavailable")

    secret = os.getenv("CRON_SECRET", "")
    if not re.fullmatch(r"[A-Za-z0-9_-]{32,128}", secret):
        raise HTTPException(503, "Recurring draft runner is unavailable")

    authorization = request.headers.getlist("authorization")
    if len(authorization) != 1 or len(authorization[0]) > 135 or not hmac.compare_digest(
        authorization[0].encode(), f"Bearer {secret}".encode()
    ):
        raise HTTPException(401, "Scheduler authentication required",
                            headers={"WWW-Authenticate": "Bearer"})

    database_url = os.getenv("VAYAD_RECURRING_DRAFTS_DATABASE_URL", "").strip()
    if not database_url.startswith(("postgresql://", "postgres://")):
        raise HTTPException(503, "Recurring draft runner is unavailable")
    try:
        count = run_due_drafts(database_url)
        if count == 50:
            log.warning("Recurring draft runner reached its batch limit")
        return RecurringRunResult(drafts_created=count)
    except (psycopg.Error, ValueError) as exc:
        log.warning("Recurring draft runner failed (%s)", type(exc).__name__)
        raise HTTPException(503, "Recurring draft runner is unavailable") from None
