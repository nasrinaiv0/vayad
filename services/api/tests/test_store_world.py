"""The store pictures show a reminder plan. It must be the one that Vayad really works out."""
import runpy
from datetime import UTC, date, datetime, time, timedelta
from pathlib import Path

import pytest

from services.api.automation import group_collection_rule
from services.api.collection_decisions import forecast

WORLD = runpy.run_path(str(Path(__file__).resolve().parents[3] / "store" / "world.py"))


@pytest.mark.parametrize("today", [date(2026, 12, 25), date(2027, 2, 17)])
def test_the_pictured_reminder_plan_is_the_real_one(today: date) -> None:
    replies, rule = WORLD["replies"](today), group_collection_rule()
    assert replies["/api/v1/automation/group-collection/template"] == rule.model_dump(mode="json", by_alias=True)
    due = today + timedelta(days=WORLD["INVOICE_TERMS"])
    real = forecast(rule, today, due, datetime.combine(today, time(6), UTC), None)
    assert replies["/api/v1/automation/preview"] == real.model_dump(mode="json", by_alias=True)
