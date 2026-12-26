"""Email a reviewed draft to a client: an HTML message showing the invoice, with the PDF attached.

Mail apps drop web fonts, vector artwork and most layout, so the invoice is not laid out again for email. The
message shows pictures of the attached PDF's own pages, which makes it the person's template exactly. The same
details are in the plain-text version and in each picture's description.

A signed-in Premium person confirms every message. Nothing here runs on a schedule. The message comes from the
mailbox the person connected and chose. Without one, Resend sends it from Vayad's own address, naming the business
and taking replies to it. Vayad keeps no copy of the message or the client's address. "Accepted" means the email service took the message; it does
not mean that it was delivered or read.
"""
from __future__ import annotations

import base64
import json
import logging
import os
import re
from collections.abc import Callable, Mapping
from contextlib import closing
from hashlib import sha256
from html import escape
from http.client import HTTPException as HTTPTransportError
from http.client import HTTPSConnection
from io import BytesIO
from threading import Lock
from typing import Annotated, Literal, NamedTuple
from uuid import UUID

import pypdfium2 as pdfium  # type: ignore[import-untyped]
from fastapi import APIRouter, HTTPException
from pydantic import AfterValidator, Field, Strict, StringConstraints

from .auth import Identity, VerifiedPrincipal
from .design_pdf import NOTICE, _amount, _day
from .domain import StrictModel
from .draft_snapshots import MAX_SNAPSHOT_BYTES, DraftContent
from .invoicing import InvoiceTotals, compute_totals
from .mail import valid_email
from .mailbox_send import OutgoingMail, open_mailbox, send_once
from .mailbox_store import (
    MailboxSetup,
    Person,
    StoredMailbox,
    mailbox_url,
    person,
    require_setup,
    send_claims,
)
from .templates import STANDARD_ID, entry_for, render_draft

log = logging.getLogger("vayad.invoice_email")

SEND_PATH = "/api/v1/draft/email"
PREVIEW_PATH = SEND_PATH + "/preview"
EMAIL_PATHS = frozenset({SEND_PATH, PREVIEW_PATH})
MAX_EMAIL_REQUEST_BYTES = MAX_SNAPSHOT_BYTES + 8_192  # the draft, plus the address and message

RESEND_HOST = "api.resend.com"
SEND_TIMEOUT_S = 15.0
MAX_REPLY_BYTES = 16_384
API_KEY = re.compile(r"re_[A-Za-z0-9_-]{8,200}")
SHOWN_PAGES = 4  # keeps the message small enough for every mail provider; the PDF has every page
PAGE_PIXELS = 1280  # sharp at the 640-pixel width it is shown at
PNG_LIMIT = 350_000  # a page with a painted background is smaller, and still clear, as a JPEG
# Apple's private addresses only accept mail from the app they were made for, so a client's reply would be lost.
PRIVATE_RELAY = "@privaterelay.appleid.com"


def _address(value: str) -> str:
    if not valid_email(value):
        raise ValueError("Enter one valid email address")
    return value


EmailAddress = Annotated[str, StringConstraints(strip_whitespace=True, max_length=254), AfterValidator(_address)]


class EmailDraft(StrictModel):
    draft: DraftContent
    mailbox_id: Annotated[UUID, Strict(False)] | None = Field(
        default=None, description="The person's own connected mailbox to send from. Without one, Vayad sends it.")


class EmailRequest(EmailDraft):
    to: EmailAddress
    message: Annotated[str, StringConstraints(max_length=1000, pattern=r"^[^\x00-\x08\x0b-\x1f\x7f]*$")] = ""
    send_id: Annotated[UUID, Strict(False)] = Field(
        description="Chosen when the person starts a message and kept for retries, so one message is sent once.")


class EmailEnvelope(StrictModel):
    """What the client will see around the message, for review before it is sent."""
    sender: str
    address: str
    reply_to: str
    subject: str
    attachment: str


class EmailPreview(EmailEnvelope):
    pages: list[str] = Field(description="The pages shown in the message, as PNG or JPEG data URLs.")


class EmailReceipt(StrictModel):
    status: Literal["accepted"] = "accepted"
    to: str


class EmailSettings(NamedTuple):
    key: str
    address: str
    database_url: str  # where each email is claimed and counted before it is sent


def email_settings(env: Mapping[str, str] | None = None) -> EmailSettings | None:
    settings = os.environ if env is None else env
    key = settings.get("VAYAD_RESEND_API_KEY", "").strip()
    address = settings.get("VAYAD_INVOICE_EMAIL_FROM", "").strip()
    database_url = mailbox_url(settings)
    if settings.get("VAYAD_INVOICE_EMAIL_ENABLED") != "1" or not API_KEY.fullmatch(key) or not valid_email(address) or database_url is None:
        return None
    return EmailSettings(key, address, database_url)


def invoice_email_configured() -> bool:
    return email_settings() is not None


# ---- Message ---------------------------------------------------------------------------------------

def _plain(value: str) -> str:
    """One line for a header: no control, direction or address characters."""
    return " ".join("".join(c if c.isprintable() and c not in '"\\<>()[]@,;:' else " " for c in value).split())


def _seller(draft: DraftContent) -> str:
    label = draft.presentation.sender_label if draft.presentation else ""
    return ((draft.sender.name if draft.sender else "") or label).strip()


def _file_name(draft: DraftContent) -> str:
    number = re.sub(r"[^A-Za-z0-9_-]+", "-", draft.draft_number or "").strip("-")[:40]
    return f"estimate-{number}.pdf" if number else "estimate.pdf"


def envelope(draft: DraftContent, user: VerifiedPrincipal, address: str, *, own_mailbox: bool = False) -> EmailEnvelope:
    """`own_mailbox` is the person's connected mailbox. It takes the replies, and Vayad is not named as the sender."""
    seller = _plain(_seller(draft))[:80]
    if not seller:
        raise HTTPException(422, "Add your business name to this invoice before you email it.")
    own = draft.sender.email.strip() if draft.sender else ""
    account = user.email or ""
    reply_to = address if own_mailbox else next((a for a in (own, account) if valid_email(a) and not a.lower().endswith(PRIVATE_RELAY)), None)
    if reply_to is None:
        raise HTTPException(422, "Add your business email to this invoice, so your client can reply to you.")
    number = _plain(draft.draft_number or "")
    return EmailEnvelope(sender=seller if own_mailbox else f"{seller} via Vayad", address=address, reply_to=reply_to, attachment=_file_name(draft),
                         subject=f"Estimate {number} from {seller}" if number else f"Estimate from {seller}")


class Page(NamedTuple):
    kind: Literal["png", "jpeg"]
    data: str  # base64

    @property
    def url(self) -> str:
        return f"data:image/{self.kind};base64,{self.data}"


_pdfium = Lock()  # PDFium must not be used by two threads at once


def page_pictures(pdf: bytes) -> tuple[list[Page], int]:
    """Pictures of the first pages, and how many pages are left in the PDF."""
    pages: list[Page] = []
    with _pdfium:
        document = pdfium.PdfDocument(pdf)
        try:
            count = len(document)
            for number in range(min(count, SHOWN_PAGES)):
                page = document[number]
                picture = page.render(scale=PAGE_PIXELS / page.get_width()).to_pil().convert("RGB")
                output = BytesIO()
                picture.save(output, "PNG", optimize=True)
                kind: Literal["png", "jpeg"] = "png"
                if output.tell() > PNG_LIMIT:
                    output, kind = BytesIO(), "jpeg"
                    picture.save(output, "JPEG", quality=88, optimize=True, subsampling=0)
                pages.append(Page(kind, base64.b64encode(output.getvalue()).decode()))
        finally:
            document.close()
    return pages, count - len(pages)


INK, MUTED = "#16191D", "#5B636D"


def _text(draft: DraftContent, message: str, head: EmailEnvelope, closing: str) -> str:
    """The same invoice in words, for mail apps that show text only."""
    invoice = draft.invoice
    totals = compute_totals(invoice)
    digits = len(totals.total.partition(".")[2])
    rows = [(line.description, amount.total) for line, amount in zip(invoice.items, totals.lines, strict=True)]
    rows.append(("Subtotal", totals.subtotal))
    if totals.discount_total.strip("0."):
        rows.append(("Discount", "-" + totals.discount_total))
    if totals.tax_total.strip("0."):
        inclusive = any(line.tax_inclusive for line in invoice.items)
        rows.append(("Tax (included where marked)" if inclusive else "Tax", totals.tax_total))
    lines = [message, "", _headline(draft, totals), "", *(f"{label}: {_amount(value, digits)}" for label, value in rows),
             "", f"The PDF is attached: {head.attachment}", "", NOTICE + ".", closing]
    return "\n".join(lines).strip() + "\n"


def _headline(draft: DraftContent, totals: InvoiceTotals) -> str:
    digits = len(totals.total.partition(".")[2])
    title = f"Estimate {draft.draft_number}" if draft.draft_number else "Estimate"
    return (f"{title} from {_seller(draft)}: {draft.invoice.currency} {_amount(totals.total, digits)}, "
            f"due {_day(draft.invoice.due_date)}")


def compose(draft: DraftContent, message: str, head: EmailEnvelope, *, shown: int, more: int) -> tuple[str, str]:
    """The HTML and plain-text versions. Everything a person typed is escaped; nothing is loaded from the web."""
    message = message.strip()
    headline = _headline(draft, compute_totals(draft.invoice))
    closing = f"Sent by {_seller(draft)} with Vayad. Reply to this email to reach them at {head.reply_to}."
    note = (f'<p dir="auto" style="margin:0;padding:0 4px 24px;color:{INK};font-size:16px;line-height:25px;word-break:break-word">'
            f'{escape(message).replace(chr(10), "<br>")}</p>' if message else "")
    pages = "".join(
        f'<img src="cid:page-{number}" width="640" alt="{escape(headline if number == 1 else f"Page {number} of the invoice")}" '
        f'style="display:block;width:100%;max-width:640px;height:auto;margin:0 0 12px;border:0;color:{INK};font-size:16px;line-height:24px">'
        for number in range(1, shown + 1))
    rest = f"{more} more {'page' if more == 1 else 'pages'} in the attached PDF.<br>" if more else ""
    html = f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<meta name="color-scheme" content="light"><title>{escape(head.subject)}</title></head>
<body style="margin:0;padding:0;background:#EEF0F3;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
<div style="display:none;max-height:0;overflow:hidden">{escape(headline)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#EEF0F3"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px"><tr><td>{note}{pages}
<p style="margin:0;padding:8px 4px;color:{MUTED};font-size:13px;line-height:19px;word-break:break-word">{rest}{escape(NOTICE)}.<br>{escape(closing)}</p>
</td></tr></table></td></tr></table></body></html>"""
    return html, _text(draft, message, head, closing)


# ---- Provider --------------------------------------------------------------------------------------

Send = Callable[[bytes, dict[str, str]], tuple[int, bytes]]


def _send(body: bytes, headers: dict[str, str]) -> tuple[int, bytes]:
    """One HTTPS request to a fixed address. It never follows a redirect."""
    with closing(HTTPSConnection(RESEND_HOST, timeout=SEND_TIMEOUT_S)) as connection:
        connection.request("POST", "/emails", body=body, headers=headers)
        with connection.getresponse() as response:
            return response.status, response.read(MAX_REPLY_BYTES)


transport: Send = _send

UNAVAILABLE = "Email sending is unavailable right now. Nothing was sent."
UNCONFIRMED = "We couldn't confirm that the email was sent. Try again: the same email won't be sent twice."
REFUSALS = {  # the provider's own error names
    "daily_quota_exceeded": (429, "The email service has reached its limit. Nothing was sent. Try again tomorrow."),
    "monthly_quota_exceeded": (429, "The email service has reached its monthly limit. Nothing was sent."),
    "rate_limit_exceeded": (429, "The email service is busy. Nothing was sent. Try again in a moment."),
    "concurrent_idempotent_requests": (409, "This email is already being sent. Wait a moment before you try again."),
    "invalid_idempotent_request": (409, "This email may already have been sent. Check with your client before you send it again."),
}


def _refusal(status: int, body: bytes) -> HTTPException:
    try:
        name = json.loads(body)["name"]
    except (ValueError, KeyError, TypeError, RecursionError):
        name = None
    known = isinstance(name, str) and re.fullmatch(r"[a-z_]{1,48}", name)
    log.warning("invoice email refused (HTTP %d, %s)", status, name if known else "unnamed")
    if isinstance(name, str) and name in REFUSALS:
        return HTTPException(*REFUSALS[name])
    if status in (400, 422):
        return HTTPException(422, "The email service did not accept this message. Check the client's address.")
    if status == 429 or 400 <= status < 500:
        return HTTPException(503, UNAVAILABLE)
    return HTTPException(502, UNCONFIRMED)


def _attachments(head: EmailEnvelope, pdf: bytes, pages: list[Page]) -> list[dict[str, str]]:
    # Mail apps block data: images, so each page travels inside the message and is shown by its ID.
    return [{"filename": head.attachment, "content": base64.b64encode(pdf).decode(), "content_type": "application/pdf"}, *(
        {"filename": f"page-{number}.{page.kind}", "content": page.data, "content_type": f"image/{page.kind}", "content_id": f"page-{number}"}
        for number, page in enumerate(pages, 1))]


def _pdf(draft: DraftContent, sender: VerifiedPrincipal) -> bytes:
    template = draft.presentation.catalog_template if draft.presentation else None
    return render_draft(draft, sender, entry_for(template.id if template else STANDARD_ID),
                        template.orientation if template else "portrait", repeatable=True)


def _digest(user: VerifiedPrincipal, request: EmailRequest) -> bytes:
    """Same person, mailbox, message, client and draft: same digest, so a retry returns the first result."""
    return sha256(f"{user.subject}\n{request.model_dump_json()}".encode()).digest()


def _sender(user: Identity) -> VerifiedPrincipal:
    if user is None:
        raise HTTPException(401, "Verified workspace session required", headers={"WWW-Authenticate": "Bearer"})
    if not user.premium:
        raise HTTPException(403, "Active premium subscription required")
    if not user.workspace.startswith("personal:"):
        raise HTTPException(403, "Email an invoice from your personal workspace")
    return user


class OwnMailbox(NamedTuple):
    setup: MailboxSetup
    who: Person
    stored: StoredMailbox


class Origin(NamedTuple):
    head: EmailEnvelope
    by: EmailSettings | OwnMailbox


def _origin(request: EmailDraft, user: VerifiedPrincipal) -> Origin:
    """The mailbox the person chose, or Vayad's own address when they chose none."""
    if request.mailbox_id is not None:
        setup, who = require_setup(), person(user, premium=True)
        stored = open_mailbox(setup, who, request.mailbox_id)
        return Origin(envelope(request.draft, user, stored.box.address, own_mailbox=True), OwnMailbox(setup, who, stored))
    settings = email_settings()
    if settings is None:
        raise HTTPException(503, UNAVAILABLE)
    return Origin(envelope(request.draft, user, settings.address), settings)


router = APIRouter()


@router.post(PREVIEW_PATH, operation_id="previewDraftEmail", responses={
    401: {"description": "Verified workspace session required"},
    403: {"description": "Active premium subscription required"},
    404: {"description": "The chosen mailbox is no longer connected"},
    409: {"description": "The chosen mailbox has to be connected again"},
    422: {"description": "The draft needs a business name and a reply address"},
    503: {"description": "Email sending is unavailable"},
})
def preview_email(request: EmailDraft, user: Identity) -> EmailPreview:
    """The invoice as the client will see it, who it is from and where replies go. Sends nothing."""
    sender = _sender(user)
    head = _origin(request, sender).head
    pages, _ = page_pictures(_pdf(request.draft, sender))
    return EmailPreview(**head.model_dump(), pages=[page.url for page in pages])


@router.post(SEND_PATH, operation_id="sendDraftEmail", responses={
    401: {"description": "Verified workspace session required"},
    403: {"description": "Active premium subscription required"},
    404: {"description": "The chosen mailbox is no longer connected"},
    409: {"description": "Vayad is already sending this message, or the mailbox has to be connected again"},
    413: {"description": "Draft exceeds the upload limit, or the message is too large for the mailbox"},
    422: {"description": "Invalid draft or address, or a draft that cannot be made into a PDF"},
    429: {"description": "The account's limit for one day, or the email service's limit, is reached; nothing was sent"},
    502: {"description": "The message may have been sent; the same message is never sent twice"},
    503: {"description": "Email sending is unavailable; nothing was sent"},
})
def send_email(request: EmailRequest, user: Identity) -> EmailReceipt:
    """Send one confirmed message. Accepted by the email service is not the same as delivered."""
    sender = _sender(user)
    draft = request.draft
    head, by = _origin(request, sender)
    pdf = _pdf(draft, sender)
    pages, more = page_pictures(pdf)
    html, text = compose(draft, request.message, head, shown=len(pages), more=more)
    files, digest = _attachments(head, pdf, pages), _digest(sender, request)
    if isinstance(by, OwnMailbox):
        send_once(by.setup, by.who, by.stored, OutgoingMail(head.sender, head.address, request.to, head.subject, html, text, files), digest)
    else:
        _send_by_vayad(by, person(user, premium=True), head, request.to, html, text, files, digest)
    return EmailReceipt(to=request.to)


def _send_by_vayad(settings: EmailSettings, who: Person, head: EmailEnvelope, to: str, html: str, text: str,
                   files: list[dict[str, str]], digest: bytes) -> None:
    with send_claims(settings.database_url, who) as claims:
        earlier = claims.claim(digest, to, by_vayad=True)
    if earlier == "accepted":
        return
    # After an unknown result the same email is offered again: the service knows it by its digest and sends it once.
    body = json.dumps({
        "from": f'"{head.sender}" <{head.address}>', "to": [to], "reply_to": head.reply_to,
        "subject": head.subject, "html": html, "text": text, "attachments": files,
    }).encode()
    try:
        status, reply = transport(body, {
            "Authorization": f"Bearer {settings.key}", "Content-Type": "application/json", "Accept": "application/json",
            "User-Agent": "vayad-api", "Idempotency-Key": f"vayad-{digest.hex()}"})
    except (OSError, HTTPTransportError) as exc:
        log.warning("invoice email result unknown (%s)", type(exc).__name__)
        raise HTTPException(502, UNCONFIRMED) from None
    refused = None if status in (200, 201) else _refusal(status, reply)
    # A refusal frees the day's place only when no earlier try of this email could have gone out.
    if refused is None or (earlier == "new" and refused.status_code not in (409, 502)):
        try:
            with send_claims(settings.database_url, who) as claims:
                claims.settle(digest, accepted=refused is None)
        except HTTPException:
            log.warning("invoice email result was not stored")
    if refused is not None:
        raise refused
    log.info("invoice email accepted")
