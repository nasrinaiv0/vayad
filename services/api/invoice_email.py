"""Email a reviewed draft to a client: an HTML message with the same draft attached as a PDF.

A signed-in Premium person confirms every message. Nothing here runs on a schedule. The message is sent by
Resend from Vayad's own address, names the business that sent it and takes replies to that business. Vayad
keeps no copy of the message or the address. "Accepted" means the email service took the message; it does
not mean that it was delivered or read.
"""
from __future__ import annotations

import base64
import json
import logging
import os
import re
from collections.abc import Callable
from contextlib import closing
from hashlib import sha256
from html import escape
from http.client import HTTPException as HTTPTransportError
from http.client import HTTPSConnection
from typing import Annotated, Literal, NamedTuple
from uuid import UUID

from fastapi import APIRouter, HTTPException
from pydantic import AfterValidator, Field, Strict, StringConstraints

from .auth import Identity, VerifiedPrincipal
from .design_pdf import NOTICE, _amount, _day, on_colour
from .designs import Palette
from .domain import StrictModel
from .draft_snapshots import MAX_SNAPSHOT_BYTES, PNG_PREFIX, DraftContent
from .invoicing import InvoiceTotals, TotalsError, compute_totals
from .mail import valid_email
from .templates import STANDARD_ID, entry_for, registry, render_draft

log = logging.getLogger("vayad.invoice_email")

SEND_PATH = "/api/v1/draft/email"
PREVIEW_PATH = SEND_PATH + "/preview"
EMAIL_PATHS = frozenset({SEND_PATH, PREVIEW_PATH})
MAX_EMAIL_REQUEST_BYTES = MAX_SNAPSHOT_BYTES + 8_192  # the draft, plus the address and message

RESEND_HOST = "api.resend.com"
SEND_TIMEOUT_S = 15.0
MAX_REPLY_BYTES = 16_384
API_KEY = re.compile(r"re_[A-Za-z0-9_-]{8,200}")
LISTED_ITEMS = 6  # the PDF lists them all
# Apple's private addresses only accept mail from the app they were made for, so a client's reply would be lost.
PRIVATE_RELAY = "@privaterelay.appleid.com"


def _address(value: str) -> str:
    if not valid_email(value):
        raise ValueError("Enter one valid email address")
    return value


EmailAddress = Annotated[str, StringConstraints(strip_whitespace=True, max_length=254), AfterValidator(_address)]


class EmailDraft(StrictModel):
    draft: DraftContent


class EmailRequest(EmailDraft):
    to: EmailAddress
    message: Annotated[str, StringConstraints(max_length=1000, pattern=r"^[^\x00-\x08\x0b-\x1f\x7f]*$")] = ""
    send_id: Annotated[UUID, Strict(False)] = Field(
        description="Chosen when the person starts a message and kept for retries, so one message is sent once.")


class EmailEnvelope(StrictModel):
    """What the client will see around the message, for review before it is sent."""
    sender: str
    reply_to: str
    subject: str
    attachment: str


class EmailReceipt(StrictModel):
    status: Literal["accepted"] = "accepted"
    to: str


class EmailSettings(NamedTuple):
    key: str
    address: str


def email_settings(env: dict[str, str] | None = None) -> EmailSettings | None:
    settings = os.environ if env is None else env
    key = settings.get("VAYAD_RESEND_API_KEY", "").strip()
    address = settings.get("VAYAD_INVOICE_EMAIL_FROM", "").strip()
    if settings.get("VAYAD_INVOICE_EMAIL_ENABLED") != "1" or not API_KEY.fullmatch(key) or not valid_email(address):
        return None
    return EmailSettings(key, address)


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


def envelope(draft: DraftContent, user: VerifiedPrincipal) -> EmailEnvelope:
    seller = _plain(_seller(draft))[:80]
    if not seller:
        raise HTTPException(422, "Add your business name to this invoice before you email it.")
    own = draft.sender.email.strip() if draft.sender else ""
    account = user.email or ""
    reply_to = next((a for a in (own, account) if valid_email(a) and not a.lower().endswith(PRIVATE_RELAY)), None)
    if reply_to is None:
        raise HTTPException(422, "Add your business email to this invoice, so your client can reply to you.")
    number = _plain(draft.draft_number or "")
    return EmailEnvelope(sender=f"{seller} via Vayad", reply_to=reply_to, attachment=_file_name(draft),
                         subject=f"Estimate {number} from {seller}" if number else f"Estimate from {seller}")


def _colours(draft: DraftContent) -> tuple[str, str]:
    """The header band from the invoice's own design, and a readable text colour on it."""
    presentation = draft.presentation
    if presentation and presentation.design:
        palette = presentation.design.palette
    else:
        template = presentation.catalog_template if presentation else None
        accent = registry.designs[template.id if template else STANDARD_ID].accent
        palette = Palette(ink="#111418", paper="#FFFFFF", primary=accent, secondary=accent, metal=accent, metal_light=accent)
    return palette.primary, on_colour(palette.primary, palette)


def _summary(draft: DraftContent, totals: InvoiceTotals) -> list[tuple[str, str]]:
    digits = len(totals.total.partition(".")[2])
    inclusive = any(line.tax_inclusive for line in draft.invoice.items)
    rows = [("Subtotal", totals.subtotal)]
    if totals.discount_total.strip("0."):
        rows.append(("Discount", "-" + totals.discount_total))
    if totals.tax_total.strip("0."):
        rows.append(("Tax (included where marked)" if inclusive else "Tax", totals.tax_total))
    # With nothing to add or take away, the subtotal only repeats the total above it.
    return [(label, _amount(value, digits)) for label, value in rows] if len(rows) > 1 else []


FONT = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"
INK, MUTED, LINE = "#16191D", "#5B636D", "#E3E6EA"


def _row(label: str, value: str, *, strong: bool = False) -> str:
    colour = INK if strong else MUTED
    return (f'<tr><td dir="auto" style="padding:10px 16px 10px 0;border-top:1px solid {LINE};color:{colour};'
            f'font-size:14px;line-height:20px;word-break:break-word">{escape(label)}</td>'
            f'<td align="right" valign="top" style="padding:10px 0;border-top:1px solid {LINE};color:{INK};font-size:14px;'
            f'line-height:20px;white-space:nowrap;font-variant-numeric:tabular-nums">{escape(value)}</td></tr>')


def compose(draft: DraftContent, message: str, head: EmailEnvelope, *, logo: str | None) -> tuple[str, str]:
    """The HTML and plain-text versions. Everything a person typed is escaped; nothing is loaded from the web."""
    invoice = draft.invoice
    totals = compute_totals(invoice)
    digits = len(totals.total.partition(".")[2])
    total = f"{invoice.currency} {_amount(totals.total, digits)}"
    seller = _seller(draft)
    title = f"Estimate {draft.draft_number}" if draft.draft_number else "Estimate"
    due = _day(invoice.due_date)
    dates = f"Issued {_day(invoice.issue_date)}. Due {due}."
    if draft.reference:
        dates += f" Reference {_plain(draft.reference)}."
    items = [(line.description, _amount(amount.total, digits)) for line, amount in zip(invoice.items, totals.lines, strict=True)]
    listed, more = items[:LISTED_ITEMS], len(items) - LISTED_ITEMS
    rest = f"{more} more {'item' if more == 1 else 'items'} in the attached PDF"
    summary = _summary(draft, totals)
    attached = f"The full estimate is attached: {head.attachment}"
    closing = f"Sent by {seller} with Vayad. Reply to this email to reach them at {head.reply_to}."

    band, on_band = _colours(draft)
    picture = (f'<td width="60" valign="middle"><img src="{escape(logo)}" width="44" height="44" alt="" '
               'style="display:block;width:44px;height:44px;object-fit:contain;background:#FFFFFF;border-radius:8px"></td>' if logo else "")
    note = (f'<p dir="auto" style="margin:0 0 24px;color:{INK};font-size:16px;line-height:25px;word-break:break-word">'
            f'{escape(message.strip()).replace(chr(10), "<br>")}</p>' if message.strip() else "")
    rows = "".join(_row(*item, strong=True) for item in listed)
    if more > 0:
        rows += f'<tr><td colspan="2" style="padding:10px 0;border-top:1px solid {LINE};color:{MUTED};font-size:14px;line-height:20px">{rest}</td></tr>'
    html = f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<meta name="color-scheme" content="light"><title>{escape(head.subject)}</title></head>
<body style="margin:0;padding:0;background:#EEF0F3;{FONT}">
<div style="display:none;max-height:0;overflow:hidden">{escape(total)}, due {escape(due)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#EEF0F3"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#FFFFFF;border-radius:12px;overflow:hidden">
<tr><td style="background:{band};padding:20px 28px"><table role="presentation" cellpadding="0" cellspacing="0"><tr>{picture}
<td valign="middle" dir="auto" style="color:{on_band};font-size:18px;line-height:24px;font-weight:600;word-break:break-word">{escape(seller)}</td></tr></table></td></tr>
<tr><td style="padding:28px 28px 8px">{note}
<h1 style="margin:0;color:{MUTED};font-size:15px;line-height:22px;font-weight:500">{escape(title)}</h1>
<p style="margin:2px 0 4px;color:{INK};font-size:32px;line-height:40px;font-weight:700;letter-spacing:-0.02em;font-variant-numeric:tabular-nums">{escape(total)}</p>
<p style="margin:0 0 24px;color:{MUTED};font-size:14px;line-height:20px">{escape(dates)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">{rows}</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:12px">{"".join(_row(*row) for row in summary)}</table>
<p style="margin:20px 0;padding:14px 16px;background:#F5F6F8;border-radius:8px;color:{INK};font-size:14px;line-height:20px;word-break:break-word">{escape(attached)}</p>
</td></tr>
<tr><td style="padding:18px 28px 26px;border-top:1px solid {LINE};color:{MUTED};font-size:13px;line-height:19px;word-break:break-word">
{escape(NOTICE)}.<br>{escape(closing)}</td></tr>
</table></td></tr></table></body></html>"""

    lines = [message.strip(), "", f"{title}: {total}", dates, "", *(f"{label}: {value}" for label, value in listed)]
    if more > 0:
        lines.append(rest)
    if summary:
        lines += ["", *(f"{label}: {value}" for label, value in summary)]
    lines += ["", attached, "", NOTICE + ".", closing]
    return html, "\n".join(lines).strip() + "\n"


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


def _attachments(draft: DraftContent, head: EmailEnvelope, pdf: bytes) -> list[dict[str, str]]:
    files = [{"filename": head.attachment, "content": base64.b64encode(pdf).decode(), "content_type": "application/pdf"}]
    if logo := draft.presentation.logo_png if draft.presentation else None:
        # Mail apps block data: images, so the logo travels inside the message and is shown by its ID.
        files.append({"filename": "logo.png", "content": logo.removeprefix(PNG_PREFIX), "content_type": "image/png", "content_id": "logo"})
    return files


def _once(user: VerifiedPrincipal, request: EmailRequest) -> str:
    """Same person, message, client and draft: same key, so a retry returns the first result."""
    return "vayad-" + sha256(f"{user.subject}\n{request.model_dump_json()}".encode()).hexdigest()


def _sender(user: Identity) -> VerifiedPrincipal:
    if user is None:
        raise HTTPException(401, "Verified workspace session required", headers={"WWW-Authenticate": "Bearer"})
    if not user.premium:
        raise HTTPException(403, "Active premium subscription required")
    if not user.workspace.startswith("personal:"):
        raise HTTPException(403, "Email an invoice from your personal workspace")
    return user


router = APIRouter()


@router.post(PREVIEW_PATH, operation_id="previewDraftEmail", responses={
    401: {"description": "Verified workspace session required"},
    403: {"description": "Active premium subscription required"},
    422: {"description": "The draft needs a business name and a reply address"},
    503: {"description": "Email sending is unavailable"},
})
def preview_email(request: EmailDraft, user: Identity) -> EmailEnvelope:
    """Who the email is from, where replies go and what is attached. Sends nothing."""
    sender = _sender(user)
    if email_settings() is None:
        raise HTTPException(503, UNAVAILABLE)
    return envelope(request.draft, sender)


@router.post(SEND_PATH, operation_id="sendDraftEmail", responses={
    401: {"description": "Verified workspace session required"},
    403: {"description": "Active premium subscription required"},
    409: {"description": "This message is being sent, or may already have been sent"},
    413: {"description": "Draft exceeds the upload limit"},
    422: {"description": "Invalid draft or address, or a draft that cannot be made into a PDF"},
    429: {"description": "The email service has reached its limit; nothing was sent"},
    502: {"description": "The result is unknown; retrying the same message cannot send it twice"},
    503: {"description": "Email sending is unavailable; nothing was sent"},
})
def send_email(request: EmailRequest, user: Identity) -> EmailReceipt:
    """Send one confirmed message. Accepted by the email service is not the same as delivered."""
    sender = _sender(user)
    settings = email_settings()
    if settings is None:
        raise HTTPException(503, UNAVAILABLE)
    draft = request.draft
    head = envelope(draft, sender)
    template = draft.presentation.catalog_template if draft.presentation else None
    pdf = render_draft(draft, sender, entry_for(template.id if template else STANDARD_ID),
                       template.orientation if template else "portrait", repeatable=True)
    files = _attachments(draft, head, pdf)
    try:
        html, text = compose(draft, request.message, head, logo="cid:logo" if len(files) > 1 else None)
    except TotalsError:
        raise HTTPException(422, "Invalid complete draft totals") from None
    body = json.dumps({
        "from": f'"{head.sender}" <{settings.address}>', "to": [request.to], "reply_to": head.reply_to,
        "subject": head.subject, "html": html, "text": text, "attachments": files,
    }).encode()
    try:
        status, reply = transport(body, {
            "Authorization": f"Bearer {settings.key}", "Content-Type": "application/json", "Accept": "application/json",
            "User-Agent": "vayad-api", "Idempotency-Key": _once(sender, request)})
    except (OSError, HTTPTransportError) as exc:
        log.warning("invoice email result unknown (%s)", type(exc).__name__)
        raise HTTPException(502, UNCONFIRMED) from None
    if status not in (200, 201):
        raise _refusal(status, reply)
    log.info("invoice email accepted")
    return EmailReceipt(to=request.to)
