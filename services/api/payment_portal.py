"""Sandbox-only, database-backed invoice share links. No checkout or payment writes."""

import logging
import os
import re
from base64 import urlsafe_b64encode
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import date, datetime
from hmac import digest
from typing import Annotated, Literal
from urllib.parse import urlsplit
from uuid import UUID

import psycopg
from fastapi import APIRouter, Depends, HTTPException, Response
from psycopg import Connection
from psycopg.errors import InsufficientPrivilege, UniqueViolation
from pydantic import AwareDatetime, Field, Strict, StringConstraints

from .auth import Identity
from .database import DATABASE_CA, validate_database_url
from .domain import ApiErrorDetail, MarketCurrency, StrictModel
from .payments import MAX_QR_URL_LENGTH, portal_url, qr_matrix, token_hash

log = logging.getLogger(__name__)
URL_TOKEN = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{43}$")]
KEY_PATTERN = re.compile(r"[0-9a-fA-F]{64}")


@dataclass(frozen=True)
class PortalConfig:
    database_url: str = field(repr=False)
    origin: str
    key: bytes = field(repr=False)


def fragment_link(origin: str, token: str) -> str:
    # The fragment stays out of browser requests and access logs.
    return urlsplit(portal_url(origin, token))._replace(path="/pay", fragment=token).geturl()


def configured() -> PortalConfig | None:
    if (os.getenv("VAYAD_PAYMENT_PORTAL_ENABLED") != "1"
            or os.getenv("VERCEL_ENV") not in ("development", "preview")):
        return None
    url = os.getenv("VAYAD_PAYMENT_PORTAL_DATABASE_URL", "")
    origin = os.getenv("VAYAD_PAYMENT_PORTAL_ORIGIN", "")
    key = os.getenv("VAYAD_PAYMENT_PORTAL_KEY", "")
    if not KEY_PATTERN.fullmatch(key):
        return None
    try:
        validate_database_url(url, expected_user="vayad_portal_login")
        if len(fragment_link(origin, "a" * 43)) > MAX_QR_URL_LENGTH:
            return None
    except ValueError:
        return None
    return PortalConfig(url, origin, bytes.fromhex(key))


def require_config() -> PortalConfig:
    settings = configured()
    if settings is None:
        raise HTTPException(503, "Payment portal is unavailable")
    return settings


def require_manager(identity: Identity) -> tuple[UUID, UUID, UUID, str]:
    if identity is None:
        raise HTTPException(401, "Verified workspace session required",
                            headers={"WWW-Authenticate": "Bearer"})
    if identity.role not in ("owner", "admin") or identity.workspace.startswith("personal:") or (
        identity.session_id is None or identity.assurance not in ("aal1", "aal2")
    ):
        raise HTTPException(403, "Verified workspace manager required")
    return UUID(identity.workspace), UUID(identity.subject), UUID(identity.session_id), identity.assurance


Manager = Annotated[tuple[UUID, UUID, UUID, str], Depends(require_manager)]
Settings = Annotated[PortalConfig, Depends(require_config)]


@contextmanager
def portal_database(url: str) -> Iterator[Connection[tuple[object, ...]]]:
    with psycopg.connect(url, sslmode="verify-full", sslrootcert=DATABASE_CA, gssencmode="disable",
                         connect_timeout=3, prepare_threshold=None,
                         application_name="vayad-portal-api") as db:
        db.execute("set transaction isolation level read committed")
        db.execute("set local statement_timeout = '3s'")
        db.execute("set local lock_timeout = '2s'")
        login = db.execute(
            "select session_user = 'vayad_portal_login' and not "
            "(rolsuper or rolcreaterole or rolcreatedb or rolreplication or rolbypassrls) "
            "from pg_catalog.pg_roles where rolname = session_user"
        ).fetchone()
        if login != (True,):
            raise psycopg.DatabaseError("Dedicated payment portal login required")
        db.execute("set local role vayad_payment_portal_api")
        yield db


@contextmanager
def storage(settings: PortalConfig) -> Iterator[Connection[tuple[object, ...]]]:
    try:
        with portal_database(settings.database_url) as db:
            yield db
    except InsufficientPrivilege:
        raise HTTPException(403, "Payment portal workspace unavailable") from None
    except UniqueViolation:
        raise HTTPException(409, "Payment portal request was already used") from None
    except (psycopg.Error, OSError, ValueError) as exc:
        log.warning("Payment portal storage failed (%s)", type(exc).__name__)
        raise HTTPException(503, "Payment portal is unavailable") from None


class LinkRequest(StrictModel):
    request_id: Annotated[UUID, Strict(False)]


class Link(StrictModel):
    url: str
    expires_at: AwareDatetime
    qr_modules: list[list[bool]]


class Lookup(StrictModel):
    token: URL_TOKEN


class PortalInvoice(StrictModel):
    business_name: Annotated[str, Field(min_length=1, max_length=120)]
    invoice_number: Annotated[str, Field(min_length=1, max_length=80)]
    currency: MarketCurrency
    due_date: date
    outstanding_minor: Annotated[str, StringConstraints(pattern=r"^[1-9][0-9]{0,13}$")]
    expires_at: AwareDatetime


class PortalLookupResult(StrictModel):
    status: Literal["available", "missing", "limited"]
    invoice: PortalInvoice | None = None


router = APIRouter(prefix="/api/v1/payment-portal", tags=["sandbox payment portal"], responses={
    401: {"model": ApiErrorDetail, "description": "Verified session required for link management"},
    403: {"model": ApiErrorDetail, "description": "Workspace not authorized"},
    422: {"model": ApiErrorDetail, "description": "Invalid portal request"},
    503: {"model": ApiErrorDetail, "description": "Sandbox portal is unavailable"},
})


@router.post("/invoices/{invoice_id}/link", operation_id="createInvoicePortalLink", responses={
    404: {"model": ApiErrorDetail, "description": "Invoice is unavailable for sharing"},
    409: {"model": ApiErrorDetail, "description": "Request ID was used for a retired link"},
})
def create_link(invoice_id: UUID, body: LinkRequest, actor: Manager, settings: Settings) -> Link:
    """Return a sandbox link for an eligible invoice; repeat the request UUID on retry."""
    signed = digest(settings.key, b"vayad-payment-portal-v1\0" + actor[0].bytes
                    + invoice_id.bytes + body.request_id.bytes, "sha256")
    token = urlsafe_b64encode(signed).decode("ascii").rstrip("=")
    url = fragment_link(settings.origin, token)
    modules = qr_matrix(url)
    with storage(settings) as db:
        row = db.execute(
            "select vayad_private.create_invoice_portal_link(%s, %s, %s, %s, %s, %s, %s)",
            (*actor, invoice_id, body.request_id, token_hash(token)),
        ).fetchone()
        if row is None or row[0] is None:
            raise HTTPException(404, "Invoice is unavailable for sharing")
        expires = row[0]
        if not isinstance(expires, datetime) or expires.utcoffset() is None:
            raise psycopg.DatabaseError("Invalid payment portal expiry")
    return Link(url=url, expires_at=expires, qr_modules=modules)


@router.delete("/invoices/{invoice_id}/link/{request_id}", status_code=204,
               operation_id="revokeInvoicePortalLink")
def revoke_link(invoice_id: UUID, request_id: UUID, actor: Manager, settings: Settings) -> Response:
    """Revoke a managed link idempotently without returning its capability."""
    with storage(settings) as db:
        db.execute("select vayad_private.revoke_invoice_portal_link(%s, %s, %s, %s, %s, %s)",
                   (*actor, invoice_id, request_id))
    return Response(status_code=204)


@router.post("/lookup", operation_id="lookupInvoicePortal", responses={
    404: {"model": ApiErrorDetail, "description": "Portal link is unavailable"},
    429: {"model": ApiErrorDetail, "description": "Portal rate limit reached",
          "headers": {"Retry-After": {"schema": {"type": "string"}}}},
})
def lookup_link(body: Lookup, response: Response, settings: Settings) -> PortalInvoice:
    """Look up only the payable projection; opening a link does not change invoice state."""
    response.headers["X-Robots-Tag"] = "noindex, nofollow"
    with storage(settings) as db:
        row = db.execute("select vayad_private.lookup_invoice_portal_link(%s)::text",
                         (token_hash(body.token),)).fetchone()
        if row is None or not isinstance(row[0], str):
            raise psycopg.DatabaseError("Invalid payment portal lookup")
        result = PortalLookupResult.model_validate_json(row[0])
    # Ordinary 404 and 429 decisions must retain the shared admission update.
    if result.status == "limited":
        raise HTTPException(429, "Portal lookup limit reached", headers={"Retry-After": "60"})
    if result.status == "missing":
        raise HTTPException(404, "Portal link is unavailable")
    if result.invoice is None:
        raise HTTPException(503, "Payment portal is unavailable")
    return result.invoice
