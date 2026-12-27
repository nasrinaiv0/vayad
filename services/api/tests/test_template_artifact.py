"""The design and picture services can share a page without sharing any billing data."""
import json
from unittest.mock import MagicMock

from services.api.design_backgrounds import BackgroundBrief, openrouter_background
from services.api.design_pdf import render_design
from services.api.designs import openrouter_designs, template_models
from services.api.draft_snapshots import DraftContent
from services.api.tests.test_design_backgrounds import answer, picture
from services.api.tests.test_design_pdf import body, pages
from services.api.tests.test_designs import BRIEF, FREE, good_design, reply


def test_generated_artifact_survives_saving_and_printing_with_validated_artwork() -> None:
    # Only a synthetic design brief crosses the provider boundary. Rendering the
    # real invoice happens later with the saved vector shapes and the local image.
    send = MagicMock(side_effect=[reply([good_design()]), answer(picture())])
    models = template_models({"VAYAD_OPENROUTER_TEMPLATE_MODEL": FREE})
    design, = openrouter_designs(BRIEF, key="test", models=models, post=send)
    art = openrouter_background(
        BackgroundBrief(category="consulting", description="Blue lines", palette=design.palette),
        key="test", model="microsoft/mai-image-2.7-flash", post=send,
    )
    invoice = body(design)
    assert isinstance(invoice["presentation"], dict)
    invoice["presentation"]["background"] = art
    saved = DraftContent.model_validate_json(json.dumps(invoice))
    restored = DraftContent.model_validate_json(saved.model_dump_json(exclude_none=True))
    assert restored.presentation is not None
    assert restored.presentation.design == design and restored.presentation.background == art
    pdf = render_design(restored, design)
    assert pages(pdf) == 1 and b"/Subtype /Image" in pdf
    assert send.call_count == 2
    for request in send.call_args_list:
        for private in (b"Altavera", b"Rivermere", b"INV-22", b"62.50", b"accounts@example.test", b"SYNTHETIC-1"):
            assert private not in request.args[1]
