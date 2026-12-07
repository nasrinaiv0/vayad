"""Authenticated scheduler entry point for the existing recurring draft transaction."""
import hmac
import logging
import os
import re

import psycopg
from fastapi import APIRouter, HTTPException, Request
from psycopg.conninfo import conninfo_to_dict

from .domain import StrictModel

router = APIRouter(prefix="/api/v1/automation/internal")
log = logging.getLogger(__name__)


class RecurringRunResult(StrictModel):
    drafts_created: int


def run_due_drafts(database_url: str) -> int:
    host = conninfo_to_dict(database_url).get("host")
    if not isinstance(host, str) or not re.fullmatch(r"[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*", host):
        raise ValueError("A single PostgreSQL hostname is required")
    # Require TLS with hostname verification even if the configured URL asks for less.
    with psycopg.connect(database_url, sslmode="verify-full", sslrootcert="system",
                         gssencmode="disable", connect_timeout=5,
                         application_name="vayad-recurring-scheduler") as db:
        db.execute("set local statement_timeout = '8s'")
        db.execute("set local lock_timeout = '3s'")
        result = db.execute("select vayad_private.run_recurring_drafts_now()").fetchone()
        if result is None or type(result[0]) is not int or not 0 <= result[0] <= 50:
            raise psycopg.DatabaseError("Invalid recurring draft runner result")
        return result[0]


@router.get("/recurring-drafts", include_in_schema=False)
def recurring_drafts(request: Request) -> RecurringRunResult:
    secret = os.getenv("CRON_SECRET", "")
    if not re.fullmatch(r"[A-Za-z0-9_-]{32,128}", secret):
        raise HTTPException(503, "Recurring draft runner is unavailable")

    authorization = request.headers.get("authorization", "")
    if len(authorization) > 135 or not hmac.compare_digest(
        authorization.encode(), f"Bearer {secret}".encode()
    ):
        raise HTTPException(401, "Scheduler authentication required",
                            headers={"WWW-Authenticate": "Bearer"})

    database_url = os.getenv("VAYAD_RECURRING_DRAFTS_DATABASE_URL", "").strip()
    if not database_url.startswith(("postgresql://", "postgres://")):
        raise HTTPException(503, "Recurring draft runner is unavailable")
    try:
        return RecurringRunResult(drafts_created=run_due_drafts(database_url))
    except (psycopg.Error, ValueError) as exc:
        log.warning("Recurring draft runner failed (%s)", type(exc).__name__)
        raise HTTPException(503, "Recurring draft runner is unavailable") from None
