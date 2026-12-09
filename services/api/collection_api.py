"""Authenticated Autopilot reads under the caller's Supabase session."""
from __future__ import annotations

import json
from contextlib import closing
from datetime import date
from http.client import HTTPException as TransportError
from http.client import HTTPSConnection
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import (
    AwareDatetime,
    Field,
    StringConstraints,
    TypeAdapter,
    ValidationError,
    model_validator,
)

from .auth import Identity, SupabaseMembershipResolver, VerifiedPrincipal
from .domain import IsoDate, StrictModel

router = APIRouter(prefix="/api/v1/automation")
Cursor = Annotated[str, StringConstraints(pattern=r"^[1-9][0-9]{0,18}$")]
InputUUID = Annotated[UUID, Field(strict=False)]
MAX_PAGE_BYTES = 256 * 1024


class CollectionCheckpoint(StrictModel):
    job: UUID
    assignment: UUID
    days_overdue_checkpoint: Literal[7, 30]
    invoice_number: str
    issue_date: date
    due_date: date
    currency: str
    original_minor: int
    outstanding_minor: int
    prior_delivery_confirmed: bool
    scheduled_local: AwareDatetime


class CollectionActivity(StrictModel):
    id: Cursor
    invoice_id: UUID
    observed_at: AwareDatetime
    summary: str
    data: CollectionCheckpoint


class CollectionProfilePage(StrictModel):
    items: list[CollectionActivity]
    next_before: Cursor | None


ACTIVITIES = TypeAdapter(list[CollectionActivity])


@router.get("/clients/{client_id}/collection-profile", operation_id="readCollectionProfile",
            responses={401: {"description": "Verified session required"},
                       403: {"description": "Active business workspace required"},
                       503: {"description": "Activity storage is unavailable"}})
def collection_profile(
    client_id: UUID, request: Request, identity: Identity,
    before: Annotated[str | None, Query(pattern=r"^[1-9][0-9]{0,18}$")] = None,
    limit: Annotated[int, Query(ge=1, le=50)] = 25,
) -> CollectionProfilePage:
    identity = require_workspace(identity)
    cursor = int(before) if before is not None else None
    if cursor is not None and cursor > 2**63 - 1:
        raise HTTPException(422, "Invalid activity cursor")

    rows = read_records(
        request, "read_collection_profile", ACTIVITIES,
        {"p_workspace": identity.workspace, "p_client": str(client_id),
         "p_before": cursor, "p_limit": limit + 1},
    )

    items = rows[:limit]
    return CollectionProfilePage(items=items, next_before=items[-1].id if len(rows) > limit else None)


class GroupSelection(StrictModel):
    all_folders: bool = False
    folder_ids: list[InputUUID] = Field(default_factory=list, max_length=100)
    all_clients: bool = False
    client_ids: list[InputUUID] = Field(default_factory=list, max_length=100)
    client_group_ids: list[InputUUID] = Field(default_factory=list, max_length=100)

    @model_validator(mode="after")
    def explicit_selection(self) -> GroupSelection:
        if self.all_folders == bool(self.folder_ids):
            raise ValueError("Choose selected folders or all folders")
        if self.all_clients == bool(self.client_ids or self.client_group_ids):
            raise ValueError("Choose selected clients and groups or all eligible clients")
        return self


class CollectionScope(GroupSelection):
    as_of: IsoDate | None = None
    after: InputUUID | None = None
    limit: int = Field(default=25, ge=1, le=50)

    @model_validator(mode="after")
    def preview_date(self) -> CollectionScope:
        if self.as_of is not None and not date(1900, 1, 1) <= self.as_of <= date(9999, 12, 28):
            raise ValueError("Invalid preview date")
        return self


class EligibleInvoice(StrictModel):
    invoice_id: UUID
    client_id: UUID
    invoice_number: str
    due_date: date
    currency: str
    outstanding_minor: int


class CollectionScopePage(StrictModel):
    items: list[EligibleInvoice]
    next_after: UUID | None


ELIGIBLE_INVOICES = TypeAdapter(list[EligibleInvoice])


@router.post("/group-collection/preview", operation_id="previewGroupCollection",
             responses={401: {"description": "Verified session required"},
                        403: {"description": "Active workspace manager required"},
                        503: {"description": "Activity storage is unavailable"}})
def preview_group_collection(
    scope: CollectionScope, request: Request, identity: Identity,
) -> CollectionScopePage:
    identity = require_workspace(identity)
    if identity.role not in ("owner", "admin"):
        raise HTTPException(403, "Active workspace manager required")
    rows = read_records(
        request, "preview_collection_scope", ELIGIBLE_INVOICES,
        {"p_workspace": identity.workspace,
         "p_as_of": scope.as_of.isoformat() if scope.as_of else None,
         "p_all_folders": scope.all_folders, "p_folders": [str(id_) for id_ in scope.folder_ids],
         "p_all_clients": scope.all_clients, "p_clients": [str(id_) for id_ in scope.client_ids],
         "p_groups": [str(id_) for id_ in scope.client_group_ids],
         "p_after": str(scope.after) if scope.after else None, "p_limit": scope.limit + 1},
    )
    items = rows[:scope.limit]
    return CollectionScopePage(items=items,
                               next_after=items[-1].invoice_id if len(rows) > scope.limit else None)


def require_workspace(identity: Identity) -> VerifiedPrincipal:
    if identity is None:
        raise HTTPException(401, "Verified session required", headers={"WWW-Authenticate": "Bearer"})
    if identity.workspace.startswith("personal:"):
        raise HTTPException(403, "Active business workspace required")
    return identity


def read_records[T](
    request: Request, operation: Literal["read_collection_profile", "preview_collection_scope"],
    adapter: TypeAdapter[list[T]], arguments: dict[str, object],
) -> list[T]:
    try:
        return adapter.validate_json(read_rpc(request, operation, arguments))
    except ValidationError as exc:
        raise HTTPException(503, "Activity storage is unavailable") from exc


def read_rpc(request: Request, operation: Literal["read_collection_profile", "preview_collection_scope"],
             arguments: dict[str, object]) -> bytes:
    resolver = request.app.state.membership_resolver
    if not isinstance(resolver, SupabaseMembershipResolver):
        raise HTTPException(503, "Activity storage is unavailable")
    headers = {
        "Authorization": request.headers["authorization"],
        "apikey": resolver.publishable_key,
        "Content-Type": "application/json",
        "Accept": "application/json",
    }
    body = json.dumps(arguments)
    try:
        with closing(HTTPSConnection(resolver.host, timeout=3)) as connection:
            connection.request("POST", f"/rest/v1/rpc/{operation}", body, headers)
            with connection.getresponse() as response:
                if response.status in (401, 403):
                    raise HTTPException(403, "Active workspace session required")
                if response.status != 200 or response.headers.get_content_type() != "application/json":
                    raise HTTPException(503, "Activity storage is unavailable")
                payload = response.read(MAX_PAGE_BYTES + 1)
        if len(payload) > MAX_PAGE_BYTES:
            raise HTTPException(503, "Activity storage is unavailable")
        return payload
    except (TransportError, OSError) as exc:
        raise HTTPException(503, "Activity storage is unavailable") from exc
