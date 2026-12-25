"""Payment details and QR codes on invoices. The browser runs the same cases (invoice-rules.spec.ts)."""
import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from services.api.auth import VerifiedPrincipal, principal
from services.api.design_pdf import render_design
from services.api.designs import BUILT_IN, TemplateSpec, backdrop_strength, brand
from services.api.draft_snapshots import (
    DraftContent,
    create_snapshot,
    encode_snapshot,
    restore_snapshot,
)
from services.api.main import app
from services.api.payment_methods import PaymentMethod, methods_text, pay_code, scan_target
from services.api.templates import complete_document, entry_for
from services.api.tests.test_design_pdf import body, words

CASES = json.loads((Path(__file__).parents[3] / "contracts/templates/invoice-cases.json").read_text())
__all__ = ["words"]  # the fixture that records every printed string
CODE = "https://pay.example.com/luna"


@pytest.mark.parametrize("case", CASES["pay_codes"], ids=lambda case: case["why"])
def test_only_payment_codes_are_accepted(case: dict[str, str]) -> None:
    assert pay_code(case["code"]) == (case.get("stored", case["code"]) if case["ok"] else None)


@pytest.mark.parametrize("case", CASES["scan_targets"])
def test_one_code_is_found_in_the_payment_details_or_website(case: dict[str, str]) -> None:
    found = scan_target(case["payment"], case["website"])
    assert (found and found.code, found and found.label) == (case["code"], case["label"])


@pytest.mark.parametrize("case", CASES["method_texts"])
def test_methods_are_also_written_as_text(case: dict[str, object]) -> None:
    methods = [PaymentMethod.model_validate(m) for m in case["methods"]]  # type: ignore[attr-defined]
    assert methods_text(methods) == case["text"]
    assert len(methods_text(methods)) <= 1000


@pytest.mark.parametrize("case", CASES["brands"], ids=lambda case: case["design"])
def test_a_design_takes_the_logos_colours(case: dict[str, object]) -> None:
    assert brand(BUILT_IN[str(case["design"])], case["colours"]).palette.model_dump() == case["palette"]  # type: ignore[arg-type]


@pytest.mark.parametrize("case", CASES["backdrops"], ids=lambda case: case.get("backdrop", "unset"))
def test_the_background_has_the_same_strength_as_on_screen(case: dict[str, object]) -> None:
    saved = BUILT_IN["emerald"].model_dump(mode="json")
    assert "backdrop" not in saved  # older drafts keep their exact bytes
    chosen = saved | {key: case[key] for key in ("backdrop",) if key in case}
    if "strength" not in case:
        with pytest.raises(ValidationError):
            TemplateSpec.model_validate(chosen)
        return
    spec = TemplateSpec.model_validate(chosen)
    assert spec.model_dump(mode="json") == chosen
    assert backdrop_strength(spec) == case["strength"]


def test_a_draft_keeps_up_to_three_methods() -> None:
    def draft(count: int) -> DraftContent:
        return DraftContent.model_validate_json(json.dumps(body(BUILT_IN["azure"], payment_methods=[
            {"name": f"Way {i}", "details": "Luna & Co.", "code": CODE} for i in range(count)])))
    text, digest = encode_snapshot(create_snapshot(draft(3)))
    methods = restore_snapshot(text, digest).content.payment_methods
    assert methods and [m.name for m in methods] == ["Way 0", "Way 1", "Way 2"]
    for count in (0, 4):
        with pytest.raises(ValidationError):
            draft(count)
    plain, _ = encode_snapshot(create_snapshot(DraftContent.model_validate_json(json.dumps(body(BUILT_IN["azure"])))))
    assert "payment_methods" not in plain  # older saved drafts keep their exact text


@pytest.mark.parametrize("bad", [{"name": ""}, {"name": "a" * 41}, {"name": "A\nB"}, {"name": "A", "details": "a" * 161},
                                 {"name": "A", "code": "http://pay.example.com"}, {"name": "A", "code": " " + CODE}, {"name": "A", "url": CODE}])
def test_a_method_is_bounded(bad: dict[str, str]) -> None:
    with pytest.raises(ValidationError):
        PaymentMethod.model_validate(bad)


def test_the_owners_policies_are_printed(words: list[str]) -> None:
    policy = "Work starts after a 50% deposit.\nChanges after approval are quoted first."
    draft = body(BUILT_IN["azure"], policies=policy)
    text, digest = encode_snapshot(create_snapshot(DraftContent.model_validate_json(json.dumps(draft))))
    assert restore_snapshot(text, digest).content.policies == policy
    render_design(DraftContent.model_validate_json(json.dumps(draft)), BUILT_IN["azure"])
    assert policy in words
    with pytest.raises(ValidationError):
        DraftContent.model_validate_json(json.dumps(body(BUILT_IN["azure"], policies="a" * 1001)))
    standard = complete_document(entry_for("VAY-001"), DraftContent.model_validate_json(json.dumps(draft)), "portrait")
    assert ("Terms & policies", policy) in standard.sections


def test_payment_methods_need_premium_even_on_the_standard_design() -> None:
    draft = body(BUILT_IN["azure"], payment_methods=[{"name": "Card", "code": CODE}])
    draft["presentation"]["design"] = None  # type: ignore[index]
    try:
        with TestClient(app, base_url="https://localhost") as client:
            for premium, status in ((False, 403), (True, 200)):
                app.dependency_overrides[principal] = lambda premium=premium: VerifiedPrincipal(
                    subject="fictional-test", workspace="personal:fictional-test", premium=premium, role="owner")
                assert client.post("/api/v1/templates/VAY-001/draft.pdf", json=draft).status_code == status
    finally:
        app.dependency_overrides.pop(principal, None)
