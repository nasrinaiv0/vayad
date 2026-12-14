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
from .automation import RuleDefinition
from .collection_api import GroupSelection, InputUUID, require_workspace
from .database import validate_database_url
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
        schedule = [(s.schedule.anchor, s.schedule.offset_days, s.profile_checkpoint)
                    for s in self.rule.steps]
        if schedule != [("due_date", -3, None), ("due_date", 0, None),
                        ("due_date", 7, 7), ("due_date", 30, 30)]:
            raise ValueError("Group Collection requires the four due-date occurrences and checkpoints")
        return self


class GroupCommand(StrictModel):
    command_id: InputUUID
    expected_revision: Annotated[int, Field(ge=1, le=1_000_001)]
    expected_status: GroupStatus
    action: Literal["activate", "pause", "resume", "stop"]


class GroupState(StrictModel):
    id: InputUUID
    revision: int
    active_revision: int | None
    status: GroupStatus


class GroupSummary(GroupState):
    name: str


class GroupWorkflow(GroupSummary):
    rule: RuleDefinition
    scope: GroupSelection
    connection_id: InputUUID | None


class GroupWorkflowPage(StrictModel):
    items: list[GroupSummary]
    next_after: UUID | None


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
        with psycopg.connect(url, sslmode="verify-full", sslrootcert="system", gssencmode="disable",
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
    return GroupWorkflow.model_validate(row[0])


@router.get("/{workflow_id}", operation_id="readGroupWorkflow", responses=ERRORS)
def get_group_workflow(workflow_id: UUID, manager: GroupManager) -> GroupWorkflow:
    with group_database() as db:
        return read_workflow(db, manager, workflow_id)


@router.put("/{workflow_id}", operation_id="saveGroupWorkflow", responses=ERRORS)
def save_group_workflow(workflow_id: UUID, draft: DraftWorkflow, manager: GroupManager) -> GroupWorkflow:
    scope = draft.scope
    with group_database() as db:
        db.execute(
            "select vayad_private.save_group_collection"
            "(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)",
            (*manager, workflow_id, draft.expected_revision,
             Jsonb(draft.rule.model_dump(mode="json", by_alias=True)), draft.rule.digest(),
             draft.connection_id, scope.all_folders, sorted(set(scope.folder_ids)), scope.all_clients,
             sorted(set(scope.client_ids)), sorted(set(scope.client_group_ids))),
        )
        return read_workflow(db, manager, workflow_id)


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
        return GroupState.model_validate(result[0])
