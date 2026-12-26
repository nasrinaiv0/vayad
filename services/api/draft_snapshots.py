"""Canonical, complete personal-draft contract; not an invoice issuance or payment action."""
from __future__ import annotations

import base64
import binascii
import hashlib
import hmac
import json
from io import BytesIO
from typing import Annotated, Literal
from uuid import UUID

from PIL import Image
from pydantic import Field, Strict, StringConstraints, field_validator, model_validator

from .design_backgrounds import PreparedBackground
from .designs import TemplateSpec
from .domain import DraftQuote, StrictModel
from .invoicing import InvoiceDraftInput, InvoiceTotals, OptionalText, compute_totals
from .market_data import MINOR_UNITS
from .payment_methods import MAX_METHODS, PaymentMethod

MAX_TEXT_BYTES = 65_536
MAX_LOGO_CHARS = 400_000  # existing prepared browser logo limit, including the prefix
# A logo and a page background share one allowance, so saved drafts keep their stored size limit.
MAX_IMAGE_CHARS = MAX_LOGO_CHARS
MAX_SNAPSHOT_BYTES = MAX_TEXT_BYTES + MAX_IMAGE_CHARS
PNG_PREFIX = "data:image/png;base64,"
PNG_HEADER = b"\x89PNG\r\n\x1a\n\x00\x00\x00\x0dIHDR"
ClientName = Annotated[str, StringConstraints(max_length=120, pattern=r"^[^\x00-\x1f\x7f]*$")]
Reference = Annotated[str, StringConstraints(max_length=80, pattern=r"^[^\x00-\x1f\x7f]*$")]
DocumentTitle = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40,
                                                pattern=r"^[^\x00-\x1f\x7f]+$")]
ContactValue = Annotated[str, StringConstraints(max_length=254, pattern=r"^[^\x00-\x1f\x7f]*$")]
CustomFieldName = Annotated[str, StringConstraints(min_length=1, max_length=64,
                                                  pattern=r"^[^\x00-\x1f\x7f]+$")]


def is_missing(value: object) -> bool:
    return value is None


class DraftParty(StrictModel):
    """Printable details captured with the draft, without account or permission claims."""

    name: ClientName = ""
    address: OptionalText = ""
    email: ContactValue = ""
    phone: Reference = ""
    tax_id: Reference = ""
    website: ContactValue = ""


class DraftCatalogTemplate(StrictModel):
    """Only the catalog identity and page orientation belong to a saved draft."""

    id: Annotated[str, StringConstraints(pattern=r"^VAY-[0-9]{3}$")]
    orientation: Literal["portrait", "landscape"]

    @field_validator("id")
    @classmethod
    def readable_catalog_design(cls, value: str) -> str:
        # Decode historical drafts independently of the current plan.
        # The catalog's PDF endpoint imports DraftContent. Resolve its verified
        # registry at validation time so neither module depends on import order.
        from .templates import AVAILABLE

        entry = AVAILABLE.get(value)
        if entry is None or entry.tier != "free":
            raise ValueError("A supported saved invoice template is required")
        return value


class DraftPresentation(StrictModel):
    sender_label: ClientName = ""
    tagline: Reference = ""
    design: TemplateSpec | None = None
    catalog_template: DraftCatalogTemplate | None = Field(default=None, exclude_if=is_missing)
    logo_png: Annotated[str, StringConstraints(max_length=MAX_LOGO_CHARS)] | None = Field(
        default=None, exclude_if=is_missing,
        description="Prepared PNG data URL. Private and embedded in this snapshot.",
    )
    background: PreparedBackground | None = Field(
        default=None, exclude_if=is_missing,
        description="Prepared A4 WebP data URL printed behind a premium design.",
    )

    @model_validator(mode="after")
    def single_design(self) -> DraftPresentation:
        if self.design is not None and self.catalog_template is not None:
            raise ValueError("Choose only one invoice design")
        if self.background is not None and self.design is None:
            raise ValueError("A background belongs to a premium design")
        if len(self.logo_png or "") + len(self.background or "") > MAX_IMAGE_CHARS:
            raise ValueError("The logo and background are too large together")
        return self

    @field_validator("logo_png")
    @classmethod
    def valid_logo(cls, value: str | None) -> str | None:
        if value is None:
            return None
        if not value.startswith(PNG_PREFIX):
            raise ValueError("A prepared PNG data URL is required")
        try:
            data = base64.b64decode(value[len(PNG_PREFIX):], validate=True)
            if not data.startswith(PNG_HEADER) or len(data) < 24:
                raise ValueError("Invalid PNG header")
            width = int.from_bytes(data[16:20], "big")
            height = int.from_bytes(data[20:24], "big")
            if not 1 <= width <= 256 or not 1 <= height <= 256:
                raise ValueError("Draft logo is larger than 256 by 256")
            with Image.open(BytesIO(data), formats=["PNG"]) as image:
                if getattr(image, "is_animated", False):
                    raise ValueError("A single-frame PNG is required")
                image.verify()
            with Image.open(BytesIO(data), formats=["PNG"]) as image:
                image.load()
        except (binascii.Error, OSError, SyntaxError, ValueError) as exc:
            raise ValueError("Invalid prepared draft logo") from exc
        return PNG_PREFIX + base64.b64encode(data).decode("ascii")


class DraftContent(StrictModel):
    client_name: ClientName
    payment_terms_days: Literal[0, 7, 14, 30, 60]
    invoice: InvoiceDraftInput
    # Omit absent additions so historical version-one snapshots keep the same
    # canonical bytes and replay identity.
    sender: DraftParty | None = Field(default=None, exclude_if=is_missing)
    customer: DraftParty | None = Field(default=None, exclude_if=is_missing)
    document_title: DocumentTitle | None = Field(
        default=None, exclude_if=is_missing,
        description="The title printed on the invoice. Without one it is Invoice.",
    )
    draft_number: Reference | None = Field(default=None, exclude_if=is_missing)
    reference: Reference | None = Field(default=None, exclude_if=is_missing)
    payment_instructions: OptionalText | None = Field(default=None, exclude_if=is_missing)
    payment_methods: Annotated[list[PaymentMethod], Field(min_length=1, max_length=MAX_METHODS)] | None = Field(
        default=None, exclude_if=is_missing,
        description="Up to three ways to pay, printed with their QR codes on premium designs.")
    policies: OptionalText | None = Field(
        default=None, exclude_if=is_missing,
        description="The owner's own terms and policies, such as late payment, changes or refunds.")
    presentation: DraftPresentation | None = Field(default=None, exclude_if=is_missing)
    previous_draft_id: Annotated[UUID, Strict(False)] | None = Field(
        default=None, exclude_if=is_missing,
        description="Expected previous complete revision. Omit when creating an independent draft.",
    )
    custom_fields: Annotated[dict[CustomFieldName, OptionalText], Field(max_length=16)] | None = (
        Field(default=None, exclude_if=is_missing)
    )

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
        # The saved projection accepts at most 50 lines and seven major-unit price digits.
        # Validate with the same currency precision as the priced draft.
        precision = MINOR_UNITS[invoice.currency]
        if any(len(item.unit_price.partition(".")[2]) > precision for item in invoice.items):
            raise ValueError("Saved draft price exceeds the currency's minor-unit precision")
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
    presentation = validated.content.presentation
    image_chars = len((presentation.logo_png or "") + (presentation.background or "")) if presentation else 0
    if len(data) - image_chars > MAX_TEXT_BYTES:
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
