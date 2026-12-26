"""Exercise the actual adapter only against the disposable local restored CI database."""
from __future__ import annotations

import argparse
import base64
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from pathlib import Path
from threading import Barrier
from uuid import UUID

import psycopg
import pytest
from psycopg.errors import ForeignKeyViolation, InsufficientPrivilege, UniqueViolation

from services.api.auth import VerifiedPrincipal
from services.api.draft_persistence import (
    CompleteDraft,
    DraftInputError,
    LegacyDraft,
    delete_personal_draft,
    export_personal_page,
    read_personal_draft,
    save_personal_draft,
)
from services.api.draft_snapshots import DraftContent
from services.api.market_data import MINOR_UNITS

OWNER = "91000000-0000-4000-8000-000000000001"
OTHER = "91000000-0000-4000-8000-000000000002"
SESSION = "92000000-0000-4000-8000-000000000001"
OTHER_SESSION = "92000000-0000-4000-8000-000000000002"
DRAFT = UUID("93000000-0000-4000-8000-000000000001")
LEGACY_DRAFT = UUID("93000000-0000-4000-8000-000000000002")
REVISIONS = (UUID("93000000-0000-4000-8000-000000000004"),
             UUID("93000000-0000-4000-8000-000000000005"))


def principal(subject: str, session: str) -> VerifiedPrincipal:
    return VerifiedPrincipal(subject=subject, workspace=f"personal:{subject}", premium=False,
                             role="owner", session_id=session, assurance="aal1")


def content(notes: str = "Retain notes", number: str = "INV-SYNTHETIC") -> DraftContent:
    logo = Path("apps/web/tests/fixtures/fictional-logo.png").read_bytes()
    return DraftContent.model_validate({
        "client_name": "Synthetic customer",
        "payment_terms_days": 30,
        "sender": {"name": "Synthetic sender", "tax_id": "TEST-001"},
        "reference": "PO-SYNTHETIC",
        "draft_number": number,
        "presentation": {
            "sender_label": "Synthetic billing",
            "logo_png": "data:image/png;base64," + base64.b64encode(logo).decode("ascii"),
        },
        "custom_fields": {"Project": "Synthetic project"},
        "invoice": {
            "currency": "PHP", "issue_date": "2026-12-07", "due_date": "2027-01-06",
            "notes": notes, "terms": "Net 30",
            "items": [{"description": "Consulting", "quantity": "1", "unit": "hour",
                       "unit_price": "1000.00", "discount_percent": "10", "tax_percent": "12"}],
        },
    })


def save_once(socket_dir: Path, port: int) -> str:
    with psycopg.connect(dbname="vayad_snapshot_rehearsal", host=str(socket_dir),
                         port=port, connect_timeout=3) as db:
        with db.transaction():
            db.execute("set local role vayad_draft_api")
            return save_personal_draft(db, principal=principal(OWNER, SESSION),
                                       draft_id=DRAFT, content=content()).totals.total


def append_once(socket_dir: Path, port: int, draft_id: UUID) -> UUID | None:
    with psycopg.connect(dbname="vayad_snapshot_rehearsal", host=str(socket_dir),
                         port=port, connect_timeout=3) as db:
        with db.transaction():
            db.execute("set local role vayad_draft_api")
            revised = content("Updated notes").model_copy(update={"previous_draft_id": DRAFT})
            try:
                save_personal_draft(db, principal=principal(OWNER, SESSION),
                                    draft_id=draft_id, content=revised)
            except UniqueViolation:
                return None
            return draft_id


def verify_market_drafts(db: psycopg.Connection[tuple[object, ...]]) -> None:
    with db.transaction(force_rollback=True):
        db.execute("set local role vayad_draft_api")
        for currency, precision in MINOR_UNITS.items():
            row = db.execute("select vayad_private.draft_currency_minor_units(%s)", (currency,)).fetchone()
            assert row == (precision,)
        for index, (currency, price) in enumerate((("JPY", "1"), ("KWD", "1.234"), ("CLF", "1.2345"))):
            draft_id = UUID(int=UUID("93000000-0000-4000-8000-000000000020").int + index)
            request = DraftContent.model_validate({
                "client_name": "Synthetic customer", "payment_terms_days": 0,
                "invoice": {
                    "currency": currency, "issue_date": "2026-12-07", "due_date": "2026-12-07",
                    "items": [{"description": "Consulting", "quantity": "1", "unit_price": price}],
                },
            })
            actor = principal(OWNER, SESSION)
            stored = save_personal_draft(db, principal=actor, draft_id=draft_id, content=request)
            assert stored.totals.total == price
            restored = read_personal_draft(db, principal=actor, draft_id=draft_id)
            assert isinstance(restored, CompleteDraft) and restored.snapshot == stored


def verify_delete_vs_edit(socket_dir: Path, port: int) -> None:
    owner = principal(OWNER, SESSION)
    root, child = (
        UUID("93000000-0000-4000-8000-000000000030"),
        UUID("93000000-0000-4000-8000-000000000031"),
    )
    conninfo = {"dbname": "vayad_snapshot_rehearsal", "host": str(socket_dir), "port": port,
                "connect_timeout": 3}
    with psycopg.connect(**conninfo) as db:
        db.execute("set local role vayad_draft_api")
        save_personal_draft(db, principal=owner, draft_id=root, content=content(number="INV-DELETED"))
    start = Barrier(2, timeout=5)

    def edit() -> bool:
        with psycopg.connect(**conninfo) as db:
            db.execute("set local role vayad_draft_api")
            start.wait()
            try:
                save_personal_draft(db, principal=owner, draft_id=child,
                                    content=content(number="INV-DELETED").model_copy(update={"previous_draft_id": root}))
            except ForeignKeyViolation:
                return False
            return True

    def delete() -> str:
        with psycopg.connect(**conninfo) as db:
            db.execute("set local role vayad_draft_api")
            start.wait()
            return delete_personal_draft(db, principal=owner, draft_id=root)

    with ThreadPoolExecutor(max_workers=2) as pool:
        edited, deleted = pool.submit(edit), pool.submit(delete)
        result = (edited.result(), deleted.result())
    assert result in ((True, "stale"), (False, "deleted"))
    with psycopg.connect(**conninfo) as db:
        db.execute("set local role vayad_draft_api")
        if result == (True, "stale"):
            assert delete_personal_draft(db, principal=owner, draft_id=child) == "deleted"
        assert read_personal_draft(db, principal=owner, draft_id=root) is None
        assert read_personal_draft(db, principal=owner, draft_id=child) is None


def verify_one_number_per_invoice(socket_dir: Path, port: int) -> None:
    """Two devices save different invoices with the same number at the same moment: one of them must choose again."""
    owner = principal(OWNER, SESSION)
    first, second = (UUID(int=UUID("93000000-0000-4000-8000-000000000040").int + n) for n in range(2))
    conninfo = {"dbname": "vayad_snapshot_rehearsal", "host": str(socket_dir), "port": port, "connect_timeout": 3}
    start = Barrier(2, timeout=5)

    def save(draft_id: UUID) -> str | None:
        with psycopg.connect(**conninfo) as db:
            db.execute("set local role vayad_draft_api")
            start.wait()
            try:
                save_personal_draft(db, principal=owner, draft_id=draft_id, content=content(number="TWO-DEVICES-1"))
            except UniqueViolation as exc:
                return exc.diag.constraint_name
            return "saved"

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = dict(zip((first, second), pool.map(save, (first, second)), strict=True))
    assert sorted(map(str, results.values())) == ["invoice_number_used", "saved"], results
    with psycopg.connect(**conninfo) as db:
        db.execute("set local role vayad_draft_api")
        for draft_id, result in results.items():
            if result == "saved":
                assert delete_personal_draft(db, principal=owner, draft_id=draft_id) == "deleted"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--socket-dir", type=Path, default=Path("/var/run/postgresql"))
    parser.add_argument("--port", type=int, default=5432)
    parser.add_argument("--numbers", action="store_true", help="Only two saves of one invoice number, once the database knows that rule")
    args = parser.parse_args()
    if not args.socket_dir.is_absolute() or not 1 <= args.port <= 65535:
        parser.error("Use an absolute local socket directory and a valid port")
    if args.numbers:
        verify_one_number_per_invoice(args.socket_dir, args.port)
        print("Two devices cannot save different invoices with one number.")
        return
    own, other = principal(OWNER, SESSION), principal(OTHER, OTHER_SESSION)
    with psycopg.connect(dbname="vayad_snapshot_rehearsal", host=str(args.socket_dir),
                         port=args.port, connect_timeout=3) as db:
        verify_market_drafts(db)
    with ThreadPoolExecutor(max_workers=2) as pool:
        assert list(pool.map(lambda _: save_once(args.socket_dir, args.port), range(2))) == [
            "1008.00", "1008.00",
        ]
        winners = [winner for winner in pool.map(
            lambda draft_id: append_once(args.socket_dir, args.port, draft_id), REVISIONS,
        ) if winner is not None]
        assert len(winners) == 1
    with psycopg.connect(dbname="vayad_snapshot_rehearsal", host=str(args.socket_dir),
                         port=args.port, connect_timeout=3) as db:
        with db.transaction():
            db.execute("set local role vayad_draft_api")
            restored = read_personal_draft(db, principal=own, draft_id=DRAFT)
            assert isinstance(restored, CompleteDraft)
            assert restored.snapshot.content == content() and restored.snapshot.totals.total == "1008.00"
            assert restored.next_draft_id == winners[0]
            selected = read_personal_draft(db, principal=own, draft_id=winners[0])
            assert isinstance(selected, CompleteDraft) and selected.next_draft_id is None
            assert selected.snapshot.content.previous_draft_id == DRAFT
            assert read_personal_draft(db, principal=other, draft_id=winners[0]) is None
            rejected = next(revision for revision in REVISIONS if revision != winners[0])
            assert read_personal_draft(db, principal=own, draft_id=rejected) is None
            retry = save_personal_draft(db, principal=own, draft_id=winners[0],
                                        content=selected.snapshot.content)
            assert retry == selected.snapshot
            with pytest.raises(ForeignKeyViolation):
                save_personal_draft(db, principal=other, draft_id=rejected,
                                    content=selected.snapshot.content)
            with pytest.raises(DraftInputError):
                save_personal_draft(db, principal=own, draft_id=DRAFT,
                                    content=selected.snapshot.content)
            assert read_personal_draft(db, principal=other, draft_id=DRAFT) is None
            assert read_personal_draft(db, principal=own, draft_id=LEGACY_DRAFT) is None
            assert read_personal_draft(db, principal=other, draft_id=LEGACY_DRAFT) == LegacyDraft()
            own_export = export_personal_page(db, principal=own, section="drafts", after=None)
            assert own_export.next_after is None
            assert {entry.id for entry in own_export.records if entry.section == "drafts"} == {
                DRAFT, winners[0],
            }
            other_export = export_personal_page(db, principal=other, section="drafts", after=None)
            assert len(other_export.records) == 2 and all(
                entry.section == "drafts" and entry.snapshot is None for entry in other_export.records
            )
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
    verify_delete_vs_edit(args.socket_dir, args.port)
    print("Concurrent saves and delete/edit race, private export and tenant/session checks passed.")


if __name__ == "__main__":
    main()
