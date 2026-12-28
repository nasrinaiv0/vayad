"""Exercise the real guest PDF transaction on the disposable local CI snapshot."""
import os
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from hashlib import sha256
from pathlib import Path
from threading import Barrier
from unittest.mock import patch
from uuid import uuid4

import psycopg
from fastapi import HTTPException

from services.api import guest_invoice as guest

DATABASE = "vayad_snapshot_rehearsal"


@contextmanager
def local(_: str = "") -> Iterator[psycopg.Connection]:
    socket = os.getenv("PGHOST", "/var/run/postgresql")
    if not Path(socket).is_absolute() or "," in socket or os.getenv("PGHOSTADDR") or os.getenv("PGSERVICE"):
        raise RuntimeError("Use the disposable local PostgreSQL socket")
    with psycopg.connect(dbname=DATABASE, host=socket, connect_timeout=4) as db:
        db.execute("set transaction isolation level read committed")
        db.execute("set local statement_timeout = '8s'")
        db.execute("set local role vayad_draft_api")
        yield db


def verify_race(same: bool) -> None:
    key = sha256(uuid4().bytes).digest()
    start = Barrier(12)

    def attempt(index: int) -> bool:
        fingerprint = sha256(bytes([0 if same else index])).digest()
        with local() as db:
            start.wait(timeout=10)
            result = db.execute("select vayad_private.claim_guest_pdf(%s,%s)", (key, fingerprint)).fetchone()
            assert result in ((True,), (False,))
            return result == (True,)

    with ThreadPoolExecutor(max_workers=12) as pool:
        assert sum(pool.map(attempt, range(12))) == (12 if same else 1)


def verify_render() -> None:
    args = guest.GuestDownload.model_validate({
        "guest_id": uuid4(),
        "invoice": {"sender": "Sender", "client": "Recipient", "number": "G-1", "issue_date": "2028-02-28",
                    "payment_terms_days": 7, "currency": "PHP",
                    "items": [{"quantity": "2", "unit_price": "125.50", "description": "Design"}]},
    })
    changed = args.model_copy(update={"invoice": args.invoice.model_copy(update={"number": "G-2"})})
    with (patch.object(guest, "configured_database_url", return_value="local"),
          patch.object(guest, "draft_database", local)):
        with patch.object(guest, "render_draft", side_effect=HTTPException(503, "Synthetic failure")):
            try:
                guest.download(args)
                raise AssertionError("A failed render must abort the transaction")
            except HTTPException as error:
                assert error.status_code == 503
        first = guest.download(changed)
        assert bytes(first.body).startswith(b"%PDF-")
        assert first.body == guest.download(changed).body
        try:
            guest.download(args)
            raise AssertionError("Another invoice used the same guest slot")
        except HTTPException as error:
            assert error.status_code == 409


if __name__ == "__main__":
    verify_race(same=False)
    verify_race(same=True)
    verify_render()
    print("One winner for distinct invoices. All retries accepted. Render failure rolled back.")
