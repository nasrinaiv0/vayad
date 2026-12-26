"""Versioned shape for bounded personal records exports."""
from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field, JsonValue

from .domain import IsoDate, IsoDateTime, Line, StrictModel
from .draft_snapshots import DraftSnapshot

EXPORT_PAGE_SIZE = 5
# The parts the direct download adds. The database builds each record once for both.
LaterSection = Literal["recorded_payments", "client_designs", "client_details", "archived_drafts", "mailboxes",
                       "follow_ups", "message_plans", "message_accounts", "message_agreements", "message_sends",
                       "ai_reports", "terms_accepted", "account"]
ExportSection = Literal["drafts", "clients", "recurring_drafts", "recurring_runs",
                        "privacy_requests", "business_profile", LaterSection]


class DraftExportRecord(StrictModel):
    section: Literal["drafts"]
    id: UUID
    created_at: IsoDateTime
    currency: str
    items: list[Line]
    snapshot: DraftSnapshot | None


class ClientExportRecord(StrictModel):
    section: Literal["clients"]
    id: UUID
    name: str
    email: str | None


class RecurringDraftExportRecord(StrictModel):
    section: Literal["recurring_drafts"]
    id: UUID
    source_draft_id: UUID
    cadence: Literal["daily", "weekly", "monthly"]
    timezone: str
    start_date: IsoDate
    next_run_at: IsoDateTime
    enabled: bool
    last_generated_at: IsoDateTime | None


class RecurringRunExportRecord(StrictModel):
    section: Literal["recurring_runs"]
    draft_id: UUID
    timezone: str
    scheduled_at: IsoDateTime
    generated_at: IsoDateTime


class PrivacyRequestExportRecord(StrictModel):
    section: Literal["privacy_requests"]
    id: UUID
    kind: Literal["access", "rectification", "erasure", "account_deletion"]
    status: Literal["received", "in_review", "completed", "closed", "cancelled"]
    created_at: IsoDateTime
    updated_at: IsoDateTime


class BusinessProfileExportRecord(StrictModel):
    section: Literal["business_profile"]
    profile: dict[str, JsonValue]
    updated_at: IsoDateTime


class LaterExportRecord(StrictModel):
    section: LaterSection
    record: dict[str, JsonValue]


ExportRecord = Annotated[DraftExportRecord | ClientExportRecord | RecurringDraftExportRecord
                         | RecurringRunExportRecord | PrivacyRequestExportRecord
                         | BusinessProfileExportRecord | LaterExportRecord, Field(discriminator="section")]


class PersonalRecordsPage(StrictModel):
    version: Literal[2] = 2
    section: ExportSection
    records: Annotated[list[ExportRecord], Field(max_length=EXPORT_PAGE_SIZE)]
    next_after: UUID | None
