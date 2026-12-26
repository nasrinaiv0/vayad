"""The page behind "Choose when to pay" in a reminder. The client has no account: the secret in the link is the key.

The secret arrives in the request body, because the link keeps it after "#", out of addresses and logs.
"""
import logging
from collections.abc import Iterator
from contextlib import contextmanager
from hashlib import sha256
from typing import Annotated, Any

import psycopg
from fastapi import APIRouter, Depends, HTTPException
from pydantic import StringConstraints

from .domain import IsoDate, StrictModel
from .follow_up_runner import runner_database
from .follow_ups import FollowUpSetup, follow_up_setup
from .public_pages import public_page

router = APIRouter(prefix="/api/v1/pay-date", dependencies=[Depends(public_page)])
log = logging.getLogger("vayad.follow_ups")

OFF = "This page is unavailable right now. Reply to the email instead."
CLOSED = "This link is no longer open. Reply to the email instead."
REASONS = {
    "closed": (404, CLOSED),
    "limit": (409, "The date was already changed three times. Reply to the email to agree on another one."),
    "date": (422, "Choose a date from tomorrow up to 60 days from now."),
}
ERRORS: dict[int | str, dict[str, Any]] = {
    404: {"description": "The link is not open"}, 409: {"description": "No choices left"},
    422: {"description": "Invalid link or date"}, 429: {"description": "Too many tries in a minute"},
    503: {"description": "Follow-ups are not available"},
}


class PayDateLink(StrictModel):
    token: Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{43}$")]


class PayDateChoice(PayDateLink):
    date: IsoDate


class PayDate(StrictModel):
    business: str
    label: str
    amount: str
    due_date: IsoDate
    pay_on: IsoDate | None
    choices_left: int
    earliest: IsoDate
    latest: IsoDate


@contextmanager
def _database() -> Iterator[psycopg.Connection[tuple[Any, ...]]]:
    setup: FollowUpSetup | None = follow_up_setup()
    if setup is None:
        raise HTTPException(503, OFF)
    try:
        with runner_database(setup) as db:
            yield db
    except (psycopg.Error, OSError, ValueError) as error:
        log.warning("pay date storage failed (%s)", type(error).__name__)
        raise HTTPException(503, OFF) from None


def _view(db: psycopg.Connection[tuple[Any, ...]], key: bytes) -> PayDate:
    row = db.execute("select vayad_private.read_follow_up_choice(%s)", (key,)).fetchone()
    if row is None or row[0] is None:
        raise HTTPException(404, CLOSED)
    return PayDate.model_validate(row[0])


@router.post("/lookup", operation_id="readPayDate", responses=ERRORS)
def read_pay_date(request: PayDateLink) -> PayDate:
    """Only reads, so a mail scanner that opens the link changes nothing."""
    with _database() as db:
        return _view(db, sha256(request.token.encode()).digest())


@router.post("/choose", operation_id="choosePayDate", responses=ERRORS)
def choose_pay_date(request: PayDateChoice) -> PayDate:
    key = sha256(request.token.encode()).digest()
    with _database() as db:
        row = db.execute("select vayad_private.choose_follow_up_date(%s,%s)", (key, request.date)).fetchone()
        answer = row[0] if row else "closed"
        if answer != "saved":
            raise HTTPException(*REASONS[answer])
        return _view(db, key)
