"""Authenticated scheduler entry point for the existing recurring draft transaction."""
import hmac
import logging
import os
import re
import time

import psycopg
from fastapi import APIRouter, HTTPException, Request

from .database import DATABASE_CA, set_worker_role, validate_database_url, verify_worker_login
from .domain import StrictModel

router = APIRouter(prefix="/api/v1/automation/internal")
log = logging.getLogger(__name__)


BATCH_SIZE = 50
MAX_BATCHES = 8
# Stays well inside the function's 30-second limit, leaving time to answer the scheduler.
RUN_BUDGET_SECONDS = 18.0


class RecurringRunResult(StrictModel):
    drafts_created: int


def run_due_drafts(database_url: str) -> int:
    validate_database_url(database_url)
    # Require TLS with hostname verification even if the configured URL asks for less.
    with psycopg.connect(database_url, sslmode="verify-full", sslrootcert=DATABASE_CA,
                         gssencmode="disable", connect_timeout=5, prepare_threshold=None,
                         application_name="vayad-recurring-scheduler") as db:
        # A schedule that fails is left out, so that it can't stop the others. This is where someone reads about it.
        db.add_notice_handler(lambda notice: log.warning("%s", notice.message_primary))
        db.execute("set local statement_timeout = '8s'")
        db.execute("set local lock_timeout = '3s'")
        verify_worker_login(db, "vayad_recurring_runner")
        set_worker_role(db, "vayad_recurring_runner")
        result = db.execute("select vayad_private.run_recurring_drafts_now()").fetchone()
        if result is None or type(result[0]) is not int or not 0 <= result[0] <= BATCH_SIZE:
            raise psycopg.DatabaseError("Invalid recurring draft runner result")
        return result[0]


def require_scheduler(request: Request, unavailable: str) -> None:
    """Only a caller with the scheduler's secret. Without a proper secret, nobody."""
    secret = os.getenv("CRON_SECRET", "")
    if not re.fullmatch(r"[A-Za-z0-9_-]{32,128}", secret):
        raise HTTPException(503, unavailable)

    authorization = request.headers.getlist("authorization")
    if len(authorization) != 1 or len(authorization[0]) > 135 or not hmac.compare_digest(
        authorization[0].encode(), f"Bearer {secret}".encode()
    ):
        raise HTTPException(401, "Scheduler authentication required",
                            headers={"WWW-Authenticate": "Bearer"})


@router.get("/recurring-drafts", include_in_schema=False)
def recurring_drafts(request: Request) -> RecurringRunResult:
    if os.getenv("VAYAD_RECURRING_DRAFTS_ENABLED") != "1":
        raise HTTPException(503, "Recurring draft runner is unavailable")
    require_scheduler(request, "Recurring draft runner is unavailable")

    database_url = os.getenv("VAYAD_RECURRING_DRAFTS_DATABASE_URL", "").strip()
    if not database_url.startswith(("postgresql://", "postgres://")):
        raise HTTPException(503, "Recurring draft runner is unavailable")
    # The daily run drains the backlog in independent batches (audit B6) instead of leaving
    # everything past the first 50 for later days. Each batch commits on its own.
    created = 0
    deadline = time.monotonic() + RUN_BUDGET_SECONDS
    for batch in range(MAX_BATCHES):
        try:
            count = run_due_drafts(database_url)
        except (psycopg.Error, ValueError) as exc:
            log.warning("Recurring draft runner failed (%s) after %s drafts", type(exc).__name__, created)
            if batch == 0:
                raise HTTPException(503, "Recurring draft runner is unavailable") from None
            break
        created += count
        if count < BATCH_SIZE or time.monotonic() >= deadline:
            break
    else:
        log.warning("Recurring draft runner left a backlog after %s drafts", created)
    return RecurringRunResult(drafts_created=created)
