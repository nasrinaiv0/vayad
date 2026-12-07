"""Private PostgreSQL issuance transaction for a verified server actor.

An invoice ID identifies one issuance request. Keep it stable on retries. An HTTP
handler must verify the actor and approve the market before calling this boundary.
"""

from dataclasses import replace
from datetime import UTC, datetime
from uuid import UUID

from psycopg import Connection, DatabaseError

from .invoicing import InvoiceDraftInput, IssuedInvoice, issue


class InvoiceIssueConflict(ValueError):
    """The invoice ID already belongs to a different issuance request."""


def issue_invoice(
    db: Connection[tuple[object, ...]],
    *,
    invoice_id: UUID,
    workspace_id: UUID,
    client_id: UUID,
    actor_id: UUID,
    draft: InvoiceDraftInput,
    seller: dict[str, str],
    customer: dict[str, str],
) -> IssuedInvoice:
    """Issue once, or replay the existing result if the submitted snapshot matches."""
    ids = (workspace_id, client_id, actor_id, invoice_id)
    with db.transaction():
        db.execute("set local lock_timeout = '3s'")
        state = db.execute(
            "select * from vayad_private.lock_invoice_issuance(%s, %s, %s, %s)", ids
        ).fetchone()
        if state is None:
            raise DatabaseError("Invoice issuance state is unavailable")

        prefix, sequence, stored_number, stored_time, stored_digest, stored_lifecycle = state
        if isinstance(stored_number, str):
            if not isinstance(stored_time, datetime) or stored_lifecycle not in ("issued", "void"):
                raise DatabaseError("Existing invoice metadata is invalid")
            prefix, _, stored_sequence = stored_number.rpartition("-")
            if not stored_sequence.isdecimal():
                raise DatabaseError("Existing invoice number is invalid")
            sequence = int(stored_sequence)

        if not isinstance(prefix, str) or type(sequence) is not int:
            raise DatabaseError("Invoice sequence state is invalid")
        issued_at = (
            stored_time.astimezone(UTC) if isinstance(stored_time, datetime) else datetime.now(UTC)
        )
        invoice = issue(
            invoice_id=str(invoice_id), workspace_id=str(workspace_id), client_id=str(client_id),
            prefix=prefix, sequence=sequence, draft=draft, issued_at=issued_at, seller=seller,
            customer=customer,
        )
        if stored_number is not None:
            if stored_digest != invoice.snapshot_sha256:
                raise InvoiceIssueConflict("Invoice ID already has a different snapshot")
            return replace(invoice, lifecycle="void") if stored_lifecycle == "void" else invoice

        result = db.execute(
            "select vayad_private.persist_issued_invoice(%s, %s, %s, %s, %s, %s)",
            (*ids, invoice.snapshot_json, invoice.total_minor),
        ).fetchone()
        if result != (invoice.snapshot_sha256,):
            raise DatabaseError("Stored invoice snapshot digest did not match the validated snapshot")
        return invoice
