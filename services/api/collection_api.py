"""Authenticated Autopilot reads under the caller's Supabase session."""
from __future__ import annotations

import json
from contextlib import closing
from datetime import UTC, date, datetime, timedelta
from http.client import HTTPException as TransportError
from http.client import HTTPSConnection
from typing import Annotated, Literal
from uuid import UUID
from zoneinfo import ZoneInfo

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
from .automation import RuleDefinition, lead_days, validate_group_schedule
from .collection_decisions import DatedPlan, MissingDecisionFacts, ScenarioFacts, dated_plan
from .domain import IsoDate, StrictModel

router = APIRouter(prefix="/api/v1/automation")
Cursor = Annotated[str, StringConstraints(pattern=r"^[1-9][0-9]{0,18}$")]
InputUUID = Annotated[UUID, Field(strict=False)]
MAX_PAGE_BYTES = 256 * 1024
ReadOperation = Literal["read_collection_profile", "preview_collection_scope", "preview_collection_matches"]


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
    rule: RuleDefinition | None = None

    @model_validator(mode="after")
    def preview_date(self) -> CollectionScope:
        if self.as_of is not None and not date(1900, 1, 1) <= self.as_of <= date(9999, 12, 28):
            raise ValueError("Invalid preview date")
        if self.rule is not None:
            validate_group_schedule(self.rule)
        return self


class InvoiceBalance(StrictModel):
    invoice_id: UUID
    client_id: UUID
    invoice_number: str
    due_date: date
    currency: str
    outstanding_minor: int = Field(gt=0, le=99_999_999_999_999)


class MatchForecast(DatedPlan):
    issue_date: date
    payment_status: Literal["unpaid", "partially_paid"]
    reply_observed: bool
    discovery_hold: Literal["missed_date", "invalid_schedule", "missing_facts"] | None = Field(
        default=None, exclude_if=lambda value: value is None,
    )


class EligibleInvoice(InvoiceBalance):
    forecast: MatchForecast | None = Field(default=None, exclude_if=lambda value: value is None)


class MatchEvidence(InvoiceBalance):
    issue_date: date
    partly_paid: bool
    reply_observed: bool

    @model_validator(mode="after")
    def check_dates(self) -> MatchEvidence:
        if self.issue_date > self.due_date:
            raise ValueError("Invoice dates are inconsistent")
        return self

    def preview(self, rule: RuleDefinition, checked: datetime) -> EligibleInvoice:
        # No identity, balance or payment claims are accepted from a browser here.
        status: Literal["unpaid", "partially_paid"] = "partially_paid" if self.partly_paid else "unpaid"
        facts = ScenarioFacts(payment_status=status, outstanding_minor=self.outstanding_minor,
                              reply_observed=self.reply_observed, overdue=False, days_past_due=0)
        # Discovery never backfills an older cohort. A late *time* on today's
        # cohort is different: the scheduler still decides each individual run.
        hold: Literal["missed_date", "invalid_schedule", "missing_facts"] | None = None
        result = None
        if (self.due_date - checked.astimezone(ZoneInfo(rule.timezone)).date()).days < lead_days(rule):
            hold = "missed_date"
        else:
            try:
                result = dated_plan(rule, self.issue_date, self.due_date, checked, facts, invoice_backed=True)
            except MissingDecisionFacts:
                hold = "missing_facts"
            except ValueError:
                hold = "invalid_schedule"
        if result is None:
            result = DatedPlan(digest=rule.digest(), occurrences=[], simulation=[])
        details = MatchForecast(issue_date=self.issue_date, payment_status=status,
                                reply_observed=self.reply_observed, discovery_hold=hold, **result.model_dump())
        return EligibleInvoice(invoice_id=self.invoice_id, client_id=self.client_id,
                               invoice_number=self.invoice_number, due_date=self.due_date,
                               currency=self.currency, outstanding_minor=self.outstanding_minor,
                               forecast=details)


class CollectionScopePage(StrictModel):
    items: list[EligibleInvoice]
    next_after: UUID | None


ELIGIBLE_INVOICES = TypeAdapter(list[EligibleInvoice])
MATCH_EVIDENCE = TypeAdapter(list[MatchEvidence])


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
    arguments: dict[str, object] = {
        "p_workspace": identity.workspace, "p_as_of": scope.as_of.isoformat() if scope.as_of else None,
        "p_all_folders": scope.all_folders, "p_folders": [str(id_) for id_ in scope.folder_ids],
        "p_all_clients": scope.all_clients, "p_clients": [str(id_) for id_ in scope.client_ids],
        "p_groups": [str(id_) for id_ in scope.client_group_ids],
        "p_after": str(scope.after) if scope.after else None, "p_limit": scope.limit + 1,
    }
    if scope.rule is None:
        rows = read_records(request, "preview_collection_scope", ELIGIBLE_INVOICES, arguments)
        items = rows[:scope.limit]
        more = len(rows) > scope.limit
    else:
        # One session-scoped database snapshot for the whole page, even when
        # different invoices for the same client have different reply histories.
        start = scope.as_of or datetime.now(UTC).astimezone(ZoneInfo(scope.rule.timezone)).date()
        # The database looks three days ahead of the date it is given. A plan that starts
        # earlier looks further ahead, so move that date by the difference.
        lead = lead_days(scope.rule)
        try:
            arguments["p_as_of"] = (start + timedelta(days=lead - 3)).isoformat()
        except OverflowError as exc:
            raise HTTPException(422, "Invalid preview date") from exc
        evidence = read_records(request, "preview_collection_matches", MATCH_EVIDENCE, arguments)
        previous = scope.after
        if len(evidence) > scope.limit + 1:
            raise HTTPException(503, "Unexpected invoice results")
        for row in evidence:
            if ((previous is not None and row.invoice_id <= previous)
                    or (row.due_date - start).days != lead
                    or (not scope.all_clients and not scope.client_group_ids and row.client_id not in scope.client_ids)):
                raise HTTPException(503, "Unexpected invoice results")
            previous = row.invoice_id
        checked = datetime.now(UTC)
        items = [row.preview(scope.rule, checked) for row in evidence[:scope.limit]]
        more = len(evidence) > scope.limit
    return CollectionScopePage(items=items, next_after=items[-1].invoice_id if more else None)


def require_workspace(identity: Identity) -> VerifiedPrincipal:
    if identity is None:
        raise HTTPException(401, "Verified session required", headers={"WWW-Authenticate": "Bearer"})
    if identity.workspace.startswith("personal:"):
        raise HTTPException(403, "Active business workspace required")
    return identity


def read_records[T](
    request: Request, operation: ReadOperation,
    adapter: TypeAdapter[list[T]], arguments: dict[str, object],
) -> list[T]:
    try:
        return adapter.validate_json(read_rpc(request, operation, arguments))
    except ValidationError as exc:
        raise HTTPException(503, "Activity storage is unavailable") from exc


def read_rpc(request: Request, operation: ReadOperation,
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
