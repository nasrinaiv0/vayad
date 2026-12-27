import base64
import hashlib
import json
from copy import deepcopy
from pathlib import Path
from typing import Any

import pytest

from services.api.designs import BUILT_IN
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
    assert set(json.loads(text)["content"]) == {"client_name", "invoice", "payment_terms_days"}


def test_a_price_of_nine_digits_is_kept_like_the_total_allows() -> None:
    data = payload()
    data["invoice"].update(currency="IDR")
    data["invoice"]["items"][0].update(unit_price="15000000.00", discount_percent="0", tax_percent="0")
    assert create_snapshot(DraftContent.model_validate(data)).totals.total == "15000000.00"
    data["invoice"]["items"][0]["unit_price"] = "1000000000.00"
    with pytest.raises(ValueError):
        create_snapshot(DraftContent.model_validate(data))


def test_party_reference_and_presentation_fields_round_trip() -> None:
    data = payload()
    data.update({
        "sender": {"name": "Example Studio", "address": "Makati\nPhilippines", "tax_id": "TEST-123"},
        "customer": {"name": "Example client", "email": "client@example.test"},
        "draft_number": "DRAFT-42",
        "reference": "PO-42",
        "payment_instructions": "Contact the sender for payment options.",
        "presentation": {"sender_label": "Studio billing", "tagline": "Example"},
        "custom_fields": {"Project": "Training"},
    })
    content = DraftContent.model_validate(data)
    text, digest = encode_snapshot(create_snapshot(content))
    restored = restore_snapshot(text, digest)
    assert restored.content == content
    assert restored.totals.total == "1008.00"
    for field in ("draft_number", "reference", "payment_instructions", "custom_fields"):
        assert json.loads(text)["content"][field] == data[field]


def test_prepared_logo_round_trips_byte_for_byte() -> None:
    logo = Path("apps/web/tests/fixtures/fictional-logo.png").read_bytes()
    logo_url = "data:image/png;base64," + base64.b64encode(logo).decode("ascii")
    content = DraftContent.model_validate(payload() | {"presentation": {"logo_png": logo_url}})
    restored = restore_snapshot(*encode_snapshot(create_snapshot(content)))
    assert restored.content.presentation is not None
    assert restored.content.presentation.logo_png == logo_url


def test_catalog_choice_changes_retry_identity_but_preserves_historical_digest_and_totals() -> None:
    def snapshot(**presentation: object) -> tuple[str, str]:
        data = payload() | {"presentation": {"sender_label": "Studio", **presentation}}
        return encode_snapshot(create_snapshot(DraftContent.model_validate(data)))

    original = snapshot()
    # Digest from before catalog bindings were supported. Old retries must remain idempotent.
    assert original[1] == "3d8a7e27fef134bd3cfeae59d68c65fbb3aae98402050ef85e617d88b6b6edf3"
    assert snapshot(catalog_template=None) == original
    digests = {original[1]}
    for orientation in ("portrait", "landscape"):
        choice = {"id": "VAY-090", "orientation": orientation}
        text, digest = snapshot(catalog_template=choice)
        restored = restore_snapshot(text, digest)
        assert restored.totals == restore_snapshot(*original).totals
        assert restored.content.presentation is not None
        assert restored.content.presentation.model_dump()["catalog_template"] == choice
        assert encode_snapshot(restored) == (text, digest)
        digests.add(digest)
    assert len(digests) == 3


def test_custom_design_and_catalog_template_are_mutually_exclusive() -> None:
    with pytest.raises(ValueError, match="one invoice design"):
        DraftContent.model_validate(payload() | {"presentation": {
            "design": BUILT_IN["imperial"].model_dump(),
            "catalog_template": {"id": "VAY-001", "orientation": "portrait"},
        }})


@pytest.mark.parametrize("extra", [
    {"sender": {"workspace_id": "foreign"}},
    {"customer": {"owner_id": "foreign"}},
    {"reference": "A\r\nB"},
    {"presentation": {"design": {"markup": "<img>"}}},
    {"presentation": {"logo_png": "https://example.test/logo.png"}},
    {"presentation": {"logo_png": "data:image/png;base64,ZmFrZQ=="}},
    {"custom_fields": {str(i): "value" for i in range(17)}},
])
def test_draft_metadata_rejects_unsupported_fields(extra: dict[str, object]) -> None:
    with pytest.raises(ValueError):
        DraftContent.model_validate(payload() | extra)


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
                                         ("currency", "XXX")])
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
