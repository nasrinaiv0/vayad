import hashlib
import json
from copy import deepcopy
from typing import Any

import pytest

from services.api.draft_snapshots import (
    DraftContent,
    create_snapshot,
    encode_snapshot,
    restore_snapshot,
)


def payload() -> dict[str, Any]:
    return {
        "client_name": "Example client",
        "payment_terms_days": 30,
        "invoice": {
            "currency": "PHP", "issue_date": "2026-12-07", "due_date": "2027-01-06",
            "notes": "Retain this note", "terms": "Net 30",
            "items": [{"description": "Consulting", "quantity": "1", "unit": "hour",
                       "unit_price": "1000.00", "discount_percent": "10", "tax_percent": "12"}],
        },
    }


def test_complete_snapshot_round_trip_and_exact_total() -> None:
    content = DraftContent.model_validate(payload())
    snapshot = create_snapshot(content)
    text, digest = encode_snapshot(snapshot)
    restored = restore_snapshot(text, digest)
    assert restored.content == content
    assert restored.totals.total == "1008.00"
    assert restored.totals.discount_total == "100.00"
    assert restored.totals.tax_total == "108.00"
    assert encode_snapshot(restored) == (text, digest)


def test_changed_content_has_new_retry_identity() -> None:
    original = payload()
    changed = deepcopy(original)
    changed["invoice"]["notes"] = "Revised note"
    a = encode_snapshot(create_snapshot(DraftContent.model_validate(original)))
    b = encode_snapshot(create_snapshot(DraftContent.model_validate(changed)))
    assert a[1] != b[1]
    with pytest.raises(ValueError, match="digest mismatch"):
        restore_snapshot(b[0], a[1])


def test_rehashed_forged_totals_are_rejected() -> None:
    text, _ = encode_snapshot(create_snapshot(DraftContent.model_validate(payload())))
    doc = json.loads(text)
    doc["totals"]["total"] = "1000.00"
    forged = json.dumps(doc, ensure_ascii=True, sort_keys=True, separators=(",", ":"))
    with pytest.raises(ValueError, match="authoritative draft inputs"):
        restore_snapshot(forged, hashlib.sha256(forged.encode()).hexdigest())


def test_noncanonical_json_is_rejected() -> None:
    text, _ = encode_snapshot(create_snapshot(DraftContent.model_validate(payload())))
    changed = " " + text
    with pytest.raises(ValueError, match="not canonical"):
        restore_snapshot(changed, hashlib.sha256(changed.encode()).hexdigest())


@pytest.mark.parametrize("field,value", [("due_date", "2027-01-05"), ("issue_date", None),
                                         ("currency", "JPY")])
def test_incompatible_drafts_are_not_silently_coerced(field: str, value: object) -> None:
    data = payload()
    data["invoice"][field] = value
    with pytest.raises(ValueError):
        DraftContent.model_validate(data)


def test_legacy_partial_record_cannot_be_mislabeled_complete() -> None:
    with pytest.raises(ValueError):
        DraftContent.model_validate({"currency": "PHP", "items": [{"quantity": "1",
                                                                   "unit_price": "1000.00"}]})


@pytest.mark.parametrize("value", [False, 30.0, "30"])
def test_payment_terms_are_strict_integers(value: object) -> None:
    data = payload()
    data["payment_terms_days"] = value
    with pytest.raises(ValueError, match="must be an integer"):
        DraftContent.model_validate(data)
