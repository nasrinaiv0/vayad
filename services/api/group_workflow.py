"""Manager API for durable Group Collection drafts and isolated activation."""
from __future__ import annotations

import logging
import os
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Annotated, Any, Literal, Self
from uuid import UUID

import psycopg
from fastapi import APIRouter, Depends, HTTPException, Query
from psycopg import Connection
from psycopg.errors import (
    CheckViolation,
    InsufficientPrivilege,
    InvalidParameterValue,
    UniqueViolation,
)
from psycopg.types.json import Jsonb
from pydantic import Field, Strict, TypeAdapter, model_validator

from .auth import Identity
from .automation import RuleDefinition, validate_group_schedule
from .collection_api import Cursor, GroupSelection, InputUUID, require_workspace
from .collection_history import CollectionHistoryPage, RecordedTime, history_page
from .collection_plan import plan_problems
from .database import DATABASE_CA, validate_database_url
from .domain import StrictModel

router = APIRouter(prefix="/api/v1/automation/group-collection/workflows")
log = logging.getLogger(__name__)
GroupStatus = Literal["draft", "active", "paused", "stopped"]
Revision = Annotated[int, Field(ge=0, le=1_000_000)]


class DraftWorkflow(StrictModel):
    expected_revision: Revision
    rule: RuleDefinition
    scope: GroupSelection
    connection_id: Annotated[UUID, Strict(False)] | None = None

    @model_validator(mode="after")
    def group_occurrences(self) -> Self:
        # Older approvals may contain blank labels. Preserve their evidence and
        # digest, but require recognizable names for every new revision.
        if not self.rule.name.strip() or any(not step.name.strip() for step in self.rule.steps):
            raise ValueError("Name the workflow and each reminder")
        validate_group_schedule(self.rule)
        return self


class GroupCommand(StrictModel):
    command_id: InputUUID
    expected_revision: Annotated[int, Field(ge=1, le=1_000_001)]
    expected_status: GroupStatus
    expected_active_revision: Annotated[int, Field(ge=1, le=1_000_001)] | None
    action: Literal["activate", "pause", "resume", "stop"]

    @model_validator(mode="after")
    def checked_approval(self) -> Self:
        if ((self.expected_status == "draft") != (self.expected_active_revision is None)
                or (self.expected_active_revision is not None
                    and self.expected_active_revision > self.expected_revision)):
            raise ValueError("Inspect the approved workflow revision before making a change")
        return self


class GroupState(StrictModel):
    id: InputUUID
    revision: int
    active_revision: int | None
    status: GroupStatus

    @model_validator(mode="after")
    def consistent_revisions(self) -> Self:
        if not 1 <= self.revision <= 1_000_001 or (self.status == "draft") != (self.active_revision is None):
            raise ValueError("Invalid workflow state")
        if self.active_revision is not None and not 1 <= self.active_revision <= self.revision:
            raise ValueError("Invalid approved revision")
        return self


class GroupSummary(GroupState):
    name: str


class GroupWorkflow(GroupSummary):
    rule: RuleDefinition
    scope: GroupSelection
    connection_id: InputUUID | None

    @model_validator(mode="after")
    def consistent_rule(self) -> Self:
        validate_group_schedule(self.rule)
        if self.name != self.rule.name:
            raise ValueError("Workflow name does not match the saved rule")
        return self


class GroupWorkflowPage(StrictModel):
    items: list[GroupSummary]
    next_after: UUID | None


class ApprovedRevision(StrictModel):
    revision: Annotated[int, Field(ge=1, le=1_000_001)]
    approved_at: RecordedTime
    rule: RuleDefinition
    scope: GroupSelection
    connection_id: InputUUID


class GroupApproval(GroupState):
    """The latest saved state, with the separately approved, immutable definition."""

    approval: ApprovedRevision

    @model_validator(mode="after")
    def approved_version(self) -> Self:
        if self.approval.revision != self.active_revision:
            raise ValueError("Approval does not match the workflow")
        validate_group_schedule(self.approval.rule)
        return self


GROUP_PAGE = TypeAdapter(list[GroupSummary])
ERRORS: dict[int | str, dict[str, Any]] = {401: {"description": "Verified session required"},
          403: {"description": "Active workspace manager and authorized scope required"},
          409: {"description": "Workflow revision, lifecycle or command changed"},
          422: {"description": "Workflow definition, scope or command is invalid"},
          503: {"description": "Isolated workflow storage unavailable"}}


def group_configured_database_url() -> str | None:
    if (os.getenv("VAYAD_GROUP_COLLECTION_SANDBOX") != "1"
            or os.getenv("VERCEL_ENV") not in ("preview", "development")):
        return None
    url = os.getenv("VAYAD_GROUP_COLLECTION_DATABASE_URL", "")
    try:
        validate_database_url(url, expected_user="vayad_group_collection_login")
    except ValueError:
        return None
    return url


def require_group_manager(identity: Identity) -> tuple[UUID, UUID, UUID, str]:
    principal = require_workspace(identity)
    if (principal.role not in ("owner", "admin") or principal.session_id is None
            or principal.assurance not in ("aal1", "aal2")):
        raise HTTPException(403, "Active workspace manager required")
    return UUID(principal.workspace), UUID(principal.subject), UUID(principal.session_id), principal.assurance


GroupManager = Annotated[tuple[UUID, UUID, UUID, str], Depends(require_group_manager)]


@contextmanager
def group_database() -> Iterator[Connection[tuple[object, ...]]]:
    url = group_configured_database_url()
    if url is None:
        raise HTTPException(503, "Isolated workflow storage unavailable")
    try:
        with psycopg.connect(url, sslmode="verify-full", sslrootcert=DATABASE_CA, gssencmode="disable",
                             connect_timeout=3, prepare_threshold=None,
                             application_name="vayad-group-configuration") as db:
            db.execute("set local statement_timeout = '5s'")
            db.execute("set local lock_timeout = '2s'")
            scoped_login = db.execute(
                "select session_user = 'vayad_group_collection_login' and not "
                "(rolsuper or rolcreaterole or rolcreatedb or rolreplication or rolbypassrls) "
                "from pg_catalog.pg_roles where rolname = session_user"
            ).fetchone()
            if scoped_login != (True,):
                raise psycopg.DatabaseError("Dedicated collection configuration login required")
            db.execute("set local role vayad_group_collection_api")
            yield db
    except InsufficientPrivilege:
        raise HTTPException(403, "Collection workflow or scope unavailable") from None
    except (UniqueViolation, CheckViolation):
        raise HTTPException(409, "Collection workflow changed") from None
    except InvalidParameterValue:
        # Invalid drafts, commands and time zones the database rejects are the caller's to fix.
        raise HTTPException(422, "Collection workflow is invalid") from None
    except (psycopg.Error, OSError, ValueError) as error:
        log.warning("Collection configuration failed (%s)", type(error).__name__)
        raise HTTPException(503, "Isolated workflow storage unavailable") from None


READ = "select vayad_private.read_group_collection(%s,%s,%s,%s,%s,%s,%s)"


@router.get("", operation_id="listGroupWorkflows", responses=ERRORS)
def list_group_workflows(
    manager: GroupManager, after: UUID | None = None, limit: Annotated[int, Query(ge=1, le=50)] = 25,
) -> GroupWorkflowPage:
    with group_database() as db:
        rows = db.execute(READ, (*manager, None, after, limit + 1)).fetchall()
        items = GROUP_PAGE.validate_python([row[0] for row in rows])
    return GroupWorkflowPage(items=items[:limit], next_after=items[limit - 1].id if len(items) > limit else None)


class GroupOverview(StrictModel):
    active_workflows: Annotated[int, Field(ge=0)]
    paused_workflows: Annotated[int, Field(ge=0)]
    upcoming_jobs: Annotated[int, Field(ge=0)]
    due_jobs: Annotated[int, Field(ge=0)]
    running_jobs: Annotated[int, Field(ge=0)]
    awaiting_payment: Annotated[int, Field(ge=0)]
    completed_collections: Annotated[int, Field(ge=0)]
    failed_jobs: Annotated[int, Field(ge=0)]
    dead_letter_jobs: Annotated[int, Field(ge=0)]
    unknown_jobs: Annotated[int, Field(ge=0)]
    review_required_jobs: Annotated[int, Field(ge=0)]
    discovery_holds: Annotated[int, Field(ge=0)]


@router.get("/overview", operation_id="readGroupWorkflowOverview", responses=ERRORS)
def group_workflow_overview(manager: GroupManager) -> GroupOverview:
    with group_database() as db:
        row = db.execute("select vayad_private.read_group_collection_overview(%s,%s,%s,%s)", manager).fetchone()
        if row is None:
            raise psycopg.DatabaseError("Missing collection overview")
        return GroupOverview.model_validate(row[0])


def read_workflow(db: Connection[tuple[object, ...]], manager: tuple[UUID, UUID, UUID, str],
                  workflow_id: UUID) -> GroupWorkflow:
    row = db.execute(READ, (*manager, workflow_id, None, 1)).fetchone()
    if row is None:
        raise HTTPException(404, "Collection workflow unavailable")
    workflow = GroupWorkflow.model_validate(row[0])
    if workflow.id != workflow_id:
        raise psycopg.DatabaseError("Unexpected collection workflow")
    return workflow


@router.get("/history", operation_id="readGroupCollectionHistory", responses=ERRORS)
def group_collection_history(
    manager: GroupManager, before: Cursor | None = None, review_only: bool = False,
    limit: Annotated[int, Query(ge=1, le=25)] = 25,
) -> CollectionHistoryPage:
    cursor = int(before) if before is not None else None
    if cursor is not None and cursor > 2**63 - 1:
        raise HTTPException(422, "Invalid history cursor")
    with group_database() as db:
        rows = db.execute(
            "select vayad_private.read_group_collection_history(%s,%s,%s,%s,%s,%s,%s)",
            (*manager, cursor, limit + 1, review_only),
        ).fetchall()
        return history_page([row[0] for row in rows], cursor, limit, review_only)


@router.get("/{workflow_id}", operation_id="readGroupWorkflow", responses=ERRORS)
def get_group_workflow(workflow_id: UUID, manager: GroupManager) -> GroupWorkflow:
    with group_database() as db:
        return read_workflow(db, manager, workflow_id)


@router.get("/{workflow_id}/approval", operation_id="readGroupApproval",
            responses={**ERRORS, 404: {"description": "No approved schedule available"}})
def get_group_approval(workflow_id: UUID, manager: GroupManager) -> GroupApproval:
    with group_database() as db:
        row = db.execute(
            "select vayad_private.read_group_collection_approval(%s,%s,%s,%s,%s)",
            (*manager, workflow_id),
        ).fetchone()
        if row is None or row[0] is None:
            raise HTTPException(404, "Approved schedule unavailable")
        result = GroupApproval.model_validate(row[0])
        if result.id != workflow_id:
            raise psycopg.DatabaseError("Unexpected approved workflow")
        return result


@router.put("/{workflow_id}", operation_id="saveGroupWorkflow", responses=ERRORS)
def save_group_workflow(workflow_id: UUID, draft: DraftWorkflow, manager: GroupManager) -> GroupWorkflow:
    # Only a new revision must meet today's limits. What was approved before them stays as it is.
    if problems := plan_problems(draft.rule):
        first = problems[0]
        where = "" if first.step_index is None else f"Step {first.step_index + 1} '{draft.rule.steps[first.step_index].name}': "
        raise HTTPException(422, where + first.message)
    scope = draft.scope.model_copy(update={
        "folder_ids": sorted(set(draft.scope.folder_ids)),
        "client_ids": sorted(set(draft.scope.client_ids)),
        "client_group_ids": sorted(set(draft.scope.client_group_ids)),
    })
    with group_database() as db:
        db.execute(
            "select vayad_private.save_group_collection"
            "(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)",
            (*manager, workflow_id, draft.expected_revision,
             Jsonb(draft.rule.model_dump(mode="json", by_alias=True)), draft.rule.digest(),
             draft.connection_id, scope.all_folders, scope.folder_ids, scope.all_clients,
             scope.client_ids, scope.client_group_ids),
        )
        saved = read_workflow(db, manager, workflow_id)
        if (saved.revision != draft.expected_revision + 1 or saved.scope != scope
                or saved.rule != draft.rule or saved.connection_id != draft.connection_id):
            raise psycopg.DatabaseError("Unexpected collection draft confirmation")
        return saved


@router.post("/{workflow_id}/control", operation_id="controlGroupWorkflow", responses=ERRORS)
def control_group_workflow(workflow_id: UUID, command: GroupCommand, manager: GroupManager) -> GroupState:
    with group_database() as db:
        result = db.execute(
            "select vayad_private.control_group_collection(%s,%s,%s,%s,%s,%s,%s,%s,%s)",
            (*manager, workflow_id, command.expected_revision, command.expected_status,
             command.command_id, command.action),
        ).fetchone()
        if result is None:
            raise psycopg.DatabaseError("Missing collection command result")
        receipt = GroupState.model_validate(result[0])
        target = {"activate": "active", "resume": "active", "pause": "paused", "stop": "stopped"}[command.action]
        if (receipt.id != workflow_id or receipt.revision != command.expected_revision
                or receipt.status != target
                or (command.action == "activate" and receipt.active_revision != receipt.revision)):
            raise psycopg.DatabaseError("Unexpected collection command confirmation")
        # Pause, resume and stop keep the approved version unchanged in the
        # locked RPC. The saved version can be newer. Throw *inside* the database
        # context to roll the command, audit and assignment updates back together.
        if command.action != "activate" and receipt.active_revision != command.expected_active_revision:
            raise HTTPException(409, "Collection approval changed")
        # Replays return the original audit receipt. The RPC still holds the
        # workflow lock here, so a second manager's intervening change is visible.
        # Only the state is needed. A retired rule format must not block a pause.
        row = db.execute(READ, (*manager, workflow_id, None, 1)).fetchone()
        if row is None:
            raise psycopg.DatabaseError("Missing workflow after control")
        current = GroupState.model_validate(row[0], extra="ignore")
        if current.id != workflow_id:
            raise psycopg.DatabaseError("Unexpected collection workflow")
        if current != receipt:
            raise HTTPException(409, "Collection workflow changed")
        return receipt
