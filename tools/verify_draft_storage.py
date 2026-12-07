"""Exercise the actual adapter only against the disposable local restored CI database."""
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from uuid import UUID

import psycopg
import pytest
from psycopg.errors import InsufficientPrivilege, UniqueViolation

from services.api.auth import VerifiedPrincipal
from services.api.draft_persistence import (
    CompleteDraft,
    LegacyDraft,
    read_personal_draft,
    save_personal_draft,
)
from services.api.draft_snapshots import DraftContent

OWNER = "91000000-0000-4000-8000-000000000001"
OTHER = "91000000-0000-4000-8000-000000000002"
SESSION = "92000000-0000-4000-8000-000000000001"
OTHER_SESSION = "92000000-0000-4000-8000-000000000002"
DRAFT = UUID("93000000-0000-4000-8000-000000000001")
LEGACY_DRAFT = UUID("93000000-0000-4000-8000-000000000002")
DSN = "dbname=vayad_snapshot_rehearsal host=/var/run/postgresql connect_timeout=3"


def principal(subject: str, session: str) -> VerifiedPrincipal:
    return VerifiedPrincipal(subject=subject, workspace=f"personal:{subject}", premium=False,
                             role="owner", session_id=session, assurance="aal1")


def content(notes: str = "Retain notes") -> DraftContent:
    return DraftContent.model_validate({
        "client_name": "Synthetic customer",
        "payment_terms_days": 30,
        "invoice": {
            "currency": "PHP", "issue_date": "2026-12-07", "due_date": "2027-01-06",
            "notes": notes, "terms": "Net 30",
            "items": [{"description": "Consulting", "quantity": "1", "unit": "hour",
                       "unit_price": "1000.00", "discount_percent": "10", "tax_percent": "12"}],
        },
    })


def save_once() -> str:
    with psycopg.connect(DSN) as db:
        with db.transaction():
            db.execute("set local role vayad_draft_api")
            return save_personal_draft(db, principal=principal(OWNER, SESSION),
                                       draft_id=DRAFT, content=content()).totals.total


def main() -> None:
    own, other = principal(OWNER, SESSION), principal(OTHER, OTHER_SESSION)
    with ThreadPoolExecutor(max_workers=2) as pool:
        assert list(pool.map(lambda _: save_once(), range(2))) == ["1008.00", "1008.00"]
    with psycopg.connect(DSN) as db:
        with db.transaction():
            db.execute("set local role vayad_draft_api")
            restored = read_personal_draft(db, principal=own, draft_id=DRAFT)
            assert isinstance(restored, CompleteDraft)
            assert restored.snapshot.content == content() and restored.snapshot.totals.total == "1008.00"
            assert read_personal_draft(db, principal=other, draft_id=DRAFT) is None
            assert read_personal_draft(db, principal=own, draft_id=LEGACY_DRAFT) is None
            assert read_personal_draft(db, principal=other, draft_id=LEGACY_DRAFT) == LegacyDraft()
            with pytest.raises(UniqueViolation):
                save_personal_draft(db, principal=other, draft_id=LEGACY_DRAFT, content=content())
            with pytest.raises(UniqueViolation):
                save_personal_draft(db, principal=own, draft_id=DRAFT, content=content("Changed"))
            with pytest.raises(UniqueViolation):
                save_personal_draft(db, principal=other, draft_id=DRAFT, content=content())
            with pytest.raises(InsufficientPrivilege):
                read_personal_draft(db, principal=replace(own, session_id=OTHER_SESSION),
                                    draft_id=DRAFT)
            with pytest.raises(PermissionError):
                read_personal_draft(db, principal=replace(own, workspace=OTHER),
                                    draft_id=DRAFT)
            with pytest.raises(InsufficientPrivilege):
                read_personal_draft(db, principal=replace(own, assurance="aal2"),
                                    draft_id=DRAFT)
    print("Concurrent immutable retry, full round trip and tenant/session checks passed.")


if __name__ == "__main__":
    main()
