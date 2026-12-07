"""Canonical, complete personal-draft contract; not an invoice issuance or payment action."""
from __future__ import annotations

import hashlib
import hmac
import json
from typing import Annotated, Literal

from pydantic import StringConstraints, field_validator, model_validator

from .domain import DraftQuote, StrictModel
from .invoicing import InvoiceDraftInput, InvoiceTotals, compute_totals

MAX_SNAPSHOT_BYTES = 65_536
ClientName = Annotated[str, StringConstraints(max_length=120, pattern=r"^[^\x00-\x1f\x7f]*$")]


class DraftContent(StrictModel):
    client_name: ClientName
    payment_terms_days: Literal[0, 7, 14, 30, 60]
    invoice: InvoiceDraftInput

    @field_validator("payment_terms_days", mode="before")
    @classmethod
    def integer_terms(cls, value: object) -> object:
        if type(value) is not int:
            raise ValueError("Payment terms must be an integer")
        return value

    @model_validator(mode="after")
    def validate_complete(self) -> DraftContent:
        invoice = self.invoice
        if invoice.issue_date is None or invoice.due_date is None:
            raise ValueError("A saved draft needs explicit issue and due dates")
        if (invoice.due_date - invoice.issue_date).days != self.payment_terms_days:
            raise ValueError("Due date does not match payment terms")
        # The existing personal draft storage accepts three currencies, at most 50 lines,
        # and seven major-unit price digits. Never silently truncate to that projection.
        DraftQuote.model_validate({
            "currency": invoice.currency,
            "items": [{"quantity": item.quantity, "unit_price": item.unit_price}
                      for item in invoice.items],
        })
        return self


class DraftSnapshot(StrictModel):
    version: Literal[1] = 1
    content: DraftContent
    totals: InvoiceTotals

    @model_validator(mode="after")
    def verify_totals(self) -> DraftSnapshot:
        if self.totals != compute_totals(self.content.invoice):
            raise ValueError("Stored totals do not match authoritative draft inputs")
        return self


def create_snapshot(content: DraftContent) -> DraftSnapshot:
    """Calculate once using the shared invoice engine; do not accept caller-supplied totals."""
    validated = DraftContent.model_validate_json(content.model_dump_json())
    return DraftSnapshot(content=validated, totals=compute_totals(validated.invoice))


def encode_snapshot(snapshot: DraftSnapshot) -> tuple[str, str]:
    """Return bounded canonical text and its digest for an immutable retry identity."""
    validated = DraftSnapshot.model_validate_json(snapshot.model_dump_json())
    text = json.dumps(validated.model_dump(mode="json"), ensure_ascii=True,
                      sort_keys=True, separators=(",", ":"), allow_nan=False)
    data = text.encode("utf-8")
    if len(data) > MAX_SNAPSHOT_BYTES:
        raise ValueError("Draft snapshot is too large")
    return text, hashlib.sha256(data).hexdigest()


def restore_snapshot(text: str, digest: str) -> DraftSnapshot:
    """Reject corrupt, unversioned, noncanonical or financially inconsistent data."""
    data = text.encode("utf-8")
    if len(data) > MAX_SNAPSHOT_BYTES or len(digest) != 64:
        raise ValueError("Invalid draft snapshot size or digest")
    actual = hashlib.sha256(data).hexdigest()
    if not hmac.compare_digest(actual, digest):
        raise ValueError("Draft snapshot digest mismatch")
    snapshot = DraftSnapshot.model_validate_json(text)
    canonical, _ = encode_snapshot(snapshot)
    if canonical != text:
        raise ValueError("Draft snapshot is not canonical")
    return snapshot
