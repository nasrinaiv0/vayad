"""The list of a person's invoices, the next number and the words on the paper."""
from __future__ import annotations

import json
from datetime import timedelta
from io import BytesIO
from pathlib import Path
from typing import Any

import pypdfium2 as pdfium  # type: ignore[import-untyped]
import pytest
from pydantic import ValidationError

from services.api.design_pdf import render_design
from services.api.designs import BUILT_IN
from services.api.draft_snapshots import DraftContent, create_snapshot, encode_snapshot
from services.api.invoice_words import file_name, name_of, title_lines, title_of
from services.api.pdf_document import render_document
from services.api.templates import AVAILABLE, complete_document
from services.api.tests.test_client_profiles import TODAY, Database, db
from services.api.tests.test_design_pdf import body

__all__ = ["db"]

PATH = "/api/v1/personal/invoices"
CLIENT = "cc000000-0000-4000-8000-000000000001"
CASES = json.loads((Path(__file__).parents[3] / "contracts/templates/invoice-cases.json").read_text())


def row(n: int = 1, *, days: int = 9, paid: str = "0", total: str = "1000.0000", **values: object) -> dict[str, Any]:
    return {"id": f"cd000000-0000-4000-8000-{n:012}", "root_id": f"ce000000-0000-4000-8000-{n:012}", "number": f"INV-{n:04}", "client_id": CLIENT,
            "client_name": "Dirk", "issue_date": "2026-12-01", "due_date": str(TODAY + timedelta(days=days)), "currency": "PHP", "total": total,
            "paid": paid, "saved_at": "2026-12-01T08:00:00+00:00", "archived": False} | values


def listed(db: Database, *rows: dict[str, Any], **query: str) -> Any:
    db.answers["read_invoices"] = list(rows)
    return db.call("GET", f"{PATH}?today={TODAY}" + "".join(f"&{name}={value}" for name, value in query.items()))


def test_each_invoice_says_what_is_open(db: Database) -> None:
    reply = listed(db, row(1), row(2, paid="250.5000"), row(3, days=-1, paid="250.5000"), row(4, days=-9, paid="1000"), row(5, days=0),
                   row(6, total="0"), row(7, archived=True, number=None, client_id=None, client_name=""), row(8, total="900", currency="JPY"))
    assert reply.status_code == 200 and reply.headers["cache-control"] == "no-store"
    page = reply.json()
    assert [(i["state"], i["balance"]) for i in page["invoices"]] == [
        ("due", "1000.00"), ("partly_paid", "749.50"), ("overdue", "749.50"), ("paid", "0.00"), ("due", "1000.00"),
        ("nothing_to_pay", "0.00"), ("archived", "1000.00"), ("due", "900")]
    assert page["next"] is None
    assert page["invoices"][0] == {
        "id": row(1)["id"], "root_id": row(1)["root_id"], "number": "INV-0001", "client_id": CLIENT, "client_name": "Dirk", "issue_date": "2026-12-01",
        "due_date": row(1)["due_date"], "currency": "PHP", "total": "1000.00", "balance": "1000.00", "state": "due", "saved_at": "2026-12-01T08:00:00Z"}


def test_a_page_is_fifty_and_says_where_the_next_starts(db: Database) -> None:
    page = listed(db, *(row(n) for n in range(1, 52)), state="overdue", find="%20dirk%20", after=row(99)["id"]).json()
    assert len(page["invoices"]) == 50 and page["next"] == row(50)["id"]
    [(name, params)] = db.calls
    assert name == "read_invoices" and [str(value) for value in params] == ["overdue", str(TODAY), "dirk", row(99)["id"], "51"]


def test_a_list_that_changed_is_opened_again(db: Database) -> None:
    db.answers["read_invoices"] = None
    reply = db.call("GET", f"{PATH}?today={TODAY}&after={row()['id']}")
    assert (reply.status_code, reply.json()) == (404, {"detail": "Your invoices changed. Open the list again."})


def test_only_the_signed_in_owner_with_a_plan_can_ask(db: Database, monkeypatch: pytest.MonkeyPatch) -> None:
    for path in (f"{PATH}?today={TODAY}", f"{PATH}/next-number"):
        assert db.call("GET", path, signed="out").status_code == 401
    for wrong in (f"today={TODAY - timedelta(days=3)}", f"today={TODAY}&state=draft", f"today={TODAY}&find={'x' * 81}", f"today={TODAY}&after=1"):
        assert db.call("GET", f"{PATH}?{wrong}").status_code == 422, wrong
    assert db.calls == []
    monkeypatch.delenv("VAYAD_COMPLETE_DRAFTS_ENABLED")
    assert db.call("GET", f"{PATH}/next-number").status_code == 503


def test_the_next_number_comes_from_the_database(db: Database) -> None:
    db.answers["read_next_invoice_number"] = "INV-0104"
    reply = db.call("GET", f"{PATH}/next-number")
    assert (reply.status_code, reply.json()) == (200, {"number": "INV-0104"})
    db.answers["read_next_invoice_number"] = None
    assert db.call("GET", f"{PATH}/next-number").json() == {"number": ""}


def made(**changes: object) -> DraftContent:
    return DraftContent.model_validate_json(json.dumps(body(BUILT_IN["emerald"], **changes)))  # type: ignore[arg-type]


def test_a_title_is_the_persons_own_and_costs_older_invoices_nothing() -> None:
    plain, own = made(), made(document_title="  Tax invoice ")
    assert (title_of(plain), name_of(plain), file_name(plain)) == ("Invoice", "Invoice INV-22", "invoice-INV-22.pdf")
    assert (title_of(own), name_of(own), file_name(own)) == ("Tax invoice", "Tax invoice INV-22", "invoice-INV-22.pdf")
    assert (name_of(made(draft_number=None)), file_name(made(draft_number=None))) == ("Invoice", "invoice.pdf")
    assert file_name(made(draft_number="№ 7/2026 ")) == "invoice-7-2026.pdf"
    assert b"document_title" not in str(encode_snapshot(create_snapshot(plain))[0]).encode()
    for wrong in ("", "   ", "x" * 41, "Two\nlines"):
        with pytest.raises(ValidationError):
            made(document_title=wrong)


@pytest.mark.parametrize("case", CASES["titles"], ids=lambda case: case["title"])
def test_titles_print_in_the_same_lines_and_size_as_in_the_browser(case: dict[str, Any]) -> None:
    lines, size = title_lines(case["title"])
    assert (lines, round(size, 2)) == (case["lines"], case["size"])


@pytest.mark.parametrize("title", ["Tax invoice", "Billing statement", "Facture d’acompte", "W" * 40, "Счёт на оплату"])
def test_both_kinds_of_paper_carry_the_title_and_the_number(title: str) -> None:
    draft = made(document_title=title)
    design = draft.presentation.design if draft.presentation else None
    assert design is not None
    for pdf in (render_design(draft, design), render_document(complete_document(AVAILABLE["VAY-001"], draft, "portrait"))):
        document = pdfium.PdfDocument(BytesIO(pdf))
        text = " ".join(" ".join(page.get_textpage().get_text_range() for page in document).split())
        assert title.upper().replace(" ", "") in text.upper().replace(" ", "")
        assert "INV-22" in text and "Total due" in text
        for gone in ("draft", "estimate", "provisional", "not a tax", "obligation", "vayad"):
            assert gone not in text.lower(), gone
        assert document.get_metadata_dict()["Title"] == f"{title} INV-22" and document.get_metadata_dict()["Author"] == "Altavera Studio"
