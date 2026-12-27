"""How clients pay a business: names, details and QR codes the owner typed or scanned in.

Vayad prints these on an invoice. It never opens a code, moves money or checks an account.
The browser has the same rules in scan.ts; contracts/templates/invoice-cases.json holds the shared cases.
"""
from __future__ import annotations

import re
from binascii import crc_hqx
from collections.abc import Sequence
from typing import Annotated, NamedTuple

import segno
from pydantic import Field, StringConstraints, field_validator

from .domain import StrictModel

MAX_METHODS = 3
MAX_URL, MAX_CODE = 300, 500
MAX_INSTRUCTIONS = 1000  # the draft's payment_instructions limit

LINK = re.compile(r"""https://[^\s<>"'`\\]+""", re.IGNORECASE)
SITE = re.compile(r"""(?:https://)?((?:[a-z0-9](?:[a-z0-9-]{0,62})\.)+[a-z]{2,24}(?:/[^\s<>"'`\\]*)?)""", re.IGNORECASE)
PRINTABLE = re.compile(r"[\x20-\x7e\r\n]+")
MERCHANT = re.compile(r"000201[\x20-\x7e]+6304([0-9A-F]{4})")


def https_url(text: str) -> str | None:
    trimmed = re.sub(r"[.,;:!?)\]}]+$", "", text)
    if len(trimmed) > MAX_URL or not re.fullmatch(r"[\x21-\x7e]+", trimmed):
        return None
    host = re.match(r"https://([^/?#]+)", trimmed, re.IGNORECASE)
    return "https://" + trimmed[8:] if host and "." in host[1] and "@" not in host[1] else None


def pay_code(text: str) -> str | None:
    """A payment QR code Vayad may print, or None.

    Accepted: secure links, merchant codes (QR Ph, QRIS, PromptPay, PayNow, DuitNow, Pix and others that
    follow EMVCo, with a correct checksum), UPI links and European bank transfer codes.
    """
    code = text.strip()
    if len(code) > MAX_CODE or not PRINTABLE.fullmatch(code):
        return None
    if merchant := MERCHANT.fullmatch(code):
        return code if crc_hqx(code[:-4].encode(), 0xFFFF) == int(merchant[1], 16) else None
    if code.lower().startswith("https://"):
        return code if https_url(code) == code else None
    if re.match(r"upi://pay\?\S+$", code) or re.match(r"BCD\r?\n00[12]\r?\n", code):
        return code
    return None


def qr_code(code: str) -> segno.QRCode:
    """The code as it is printed on the PDF and shown in an email."""
    return segno.make_qr(code, error="m")


class PaymentMethod(StrictModel):
    """One way to pay, such as a wallet or a bank account."""

    name: Annotated[str, StringConstraints(min_length=1, max_length=40, pattern=r"^[^\x00-\x1f\x7f]+$")]
    details: Annotated[str, StringConstraints(max_length=160, pattern=r"^[^\x00-\x08\x0b\x0c\x0e-\x1f\x7f]*$")] = ""
    code: Annotated[str, StringConstraints(max_length=MAX_CODE)] | None = Field(
        default=None, exclude_if=lambda value: value is None, description="The text inside the owner's payment QR code.")

    @field_validator("code")
    @classmethod
    def payable(cls, value: str | None) -> str | None:
        if value is not None and pay_code(value) != value:
            raise ValueError("A payment QR code or a secure link is required")
        return value


def methods_text(methods: Sequence[PaymentMethod]) -> str:
    """The same details as plain text, for pages without QR codes. Links are left out when they don't fit."""
    blocks = ["\n".join(filter(None, (m.name, m.details.strip()))) for m in methods]
    room = MAX_INSTRUCTIONS - len("\n\n".join(blocks))
    for i, method in enumerate(methods):
        link = method.code if method.code and method.code.startswith("https://") else ""
        if link and link not in blocks[i] and len(link) < room:
            blocks[i] += "\n" + link
            room -= len(link) + 1
    return "\n\n".join(blocks)


class ScanTarget(NamedTuple):
    code: str
    label: str


def scan_target(payment: str, website: str) -> ScanTarget | None:
    """The code on an invoice without payment methods: the owner's payment link, or their website."""
    link = LINK.search(payment)
    if pay := https_url(link[0]) if link else None:
        return ScanTarget(pay, "Scan to pay")
    site = SITE.fullmatch(website.strip())
    visit = https_url("https://" + site[1]) if site else None
    return ScanTarget(visit, "Scan to visit us") if visit else None
