"""Narrow read model for a manager's recorded collections, separate from forecasts."""
from __future__ import annotations

from itertools import pairwise
from typing import Annotated, Literal, Self

from pydantic import AwareDatetime, Field, TypeAdapter, model_validator

from .automation import MAX_STEPS, Name, RuleDefinition
from .collection_api import Cursor
from .domain import StrictModel

# These timestamps arrive as ISO strings inside a jsonb value from PostgreSQL.
RecordedTime = Annotated[AwareDatetime, Field(strict=False)]


class CollectionHistoryStep(StrictModel):
    step_index: Annotated[int, Field(ge=0, lt=MAX_STEPS)]
    name: Name
    run_at: RecordedTime
    retry_at: RecordedTime | None
    state: Literal["scheduled", "leased", "dispatch_pending", "retry_scheduled", "provider_accepted",
                   "delivered", "bounced", "unknown", "skipped", "cancelled", "failed", "dead_letter",
                   "completed", "review"]

    @model_validator(mode="after")
    def retry_time(self) -> Self:
        if (self.state == "retry_scheduled") != (self.retry_at is not None):
            raise ValueError("Unexpected retry time")
        return self


class CollectionHistoryEntry(StrictModel):
    id: Cursor
    recorded_at: RecordedTime
    workflow_name: Name
    revision: Annotated[int, Field(ge=1, le=1_000_001)]
    timezone: str
    invoice_number: Annotated[str, Field(min_length=1, max_length=256)]
    status: Literal["held", "active", "paused", "stopped", "completed"]
    hold: Literal["missed_date", "invalid_schedule", "schedule_review"] | None
    steps: Annotated[list[CollectionHistoryStep], Field(max_length=MAX_STEPS)]

    @model_validator(mode="after")
    def consistent_history(self) -> Self:
        RuleDefinition.iana(self.timezone)
        if int(self.id) > 2**63 - 1 or (self.status == "held") != (self.hold is not None):
            raise ValueError("Invalid recorded collection")
        # Every plan has at least its day 7 and day 30 steps. A gap means a step went missing.
        if bool(self.steps) == (self.status == "held") or len(self.steps) == 1 or {
                s.step_index for s in self.steps} != set(range(len(self.steps))) or any(
            a.run_at >= b.run_at for a, b in pairwise(self.steps)
        ):
            raise ValueError("Incomplete or unordered collection schedule")
        return self

    def needs_review(self) -> bool:
        return self.hold is not None or any(
            s.state in ("failed", "unknown", "bounced", "dead_letter", "review") for s in self.steps
        )


class CollectionHistoryPage(StrictModel):
    items: list[CollectionHistoryEntry]
    next_before: Cursor | None


HISTORY = TypeAdapter(list[CollectionHistoryEntry])


def history_page(rows: list[object], before: int | None, limit: int, review_only: bool) -> CollectionHistoryPage:
    items = HISTORY.validate_python(rows)
    if len(items) > limit + 1:
        raise ValueError("Unexpected collection history size")
    for item in items:
        if (before is not None and int(item.id) >= before) or (review_only and not item.needs_review()):
            raise ValueError("Unexpected collection history window")
        before = int(item.id)
    return CollectionHistoryPage(items=items[:limit], next_before=items[limit - 1].id if len(items) > limit else None)
