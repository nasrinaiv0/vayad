import json
import re
from contextlib import nullcontext
from pathlib import Path
from typing import get_args
from unittest.mock import Mock
from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from starlette.datastructures import State

from services.api import auth, personal_drafts
from services.api.main import app
from services.api.personal_export import EXPORT_PAGE_SIZE, ExportSection, LaterSection
from services.api.tests.test_domain_security import _keys, token

ROOT = Path(__file__).resolve().parents[3]
MIGRATION = ROOT / "supabase/migrations/20261230030000_store_subscriptions.sql"


@pytest.fixture
def api(monkeypatch: pytest.MonkeyPatch) -> tuple[TestClient, dict[str, str], Mock]:
    private, config = _keys()
    resolver = Mock(spec=auth.MembershipResolver)
    resolver.resolve.return_value = auth.Membership("owner", True)
    monkeypatch.setattr(app, "state", State({"jwt_config": config, "membership_resolver": resolver}))
    for name in ("VAYAD_COMPLETE_DRAFTS_ENABLED", "VAYAD_DRAFT_PRIVACY_ENABLED"):
        monkeypatch.setenv(name, "1")
    monkeypatch.setenv("VAYAD_DRAFT_DATABASE_URL", "postgresql://vayad_draft_login@db.example/vayad")
    db = Mock()
    monkeypatch.setattr(personal_drafts, "draft_database", Mock(return_value=nullcontext(db)))
    return TestClient(app, base_url="https://localhost"), {
        "Authorization": "Bearer " + token(private), "X-Vayad-Workspace": "personal",
    }, db


def rows(section: str, count: int) -> list[tuple[UUID, str]]:
    return [(UUID(int=number + 1), json.dumps({"section": section, "record": {"id": str(UUID(int=number + 1)), "amount": "40.00"}}))
            for number in range(count)]


def test_each_later_part_comes_in_pages(api: tuple[TestClient, dict[str, str], Mock]) -> None:
    client, headers, db = api
    db.execute.return_value.fetchall.return_value = rows("recorded_payments", EXPORT_PAGE_SIZE + 1)
    page = client.get("/api/v1/personal/records/recorded_payments", headers=headers)
    assert page.status_code == 200, page.text
    assert len(page.json()["records"]) == EXPORT_PAGE_SIZE
    assert page.json()["records"][0]["record"]["amount"] == "40.00"
    assert page.json()["next_after"] == str(UUID(int=EXPORT_PAGE_SIZE))


def test_a_record_of_another_part_is_never_passed_on(api: tuple[TestClient, dict[str, str], Mock]) -> None:
    client, headers, db = api
    db.execute.return_value.fetchall.return_value = rows("mailboxes", 1)
    assert client.get("/api/v1/personal/records/follow_ups", headers=headers).status_code == 503


def test_the_pages_cover_every_part_of_the_direct_download() -> None:
    text = MIGRATION.read_text()
    source = text[text.index("function vayad_private.personal_extras("):]
    assert set(re.findall(r"^  when '(\w+)' then", source[:source.index("end $$;")], re.MULTILINE)) == set(get_args(LaterSection))
    assert set(get_args(LaterSection)) < set(get_args(ExportSection))
