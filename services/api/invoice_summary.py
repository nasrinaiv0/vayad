"""A saved invoice as part of an email: who it is from, every item, the total and how to pay.

Mail apps keep tables and inline styles and drop most other things, so that is all this uses. Nothing is loaded
from the web and nothing runs. Every amount is the stored one of the saved invoice, formatted as on its PDF.
"""
from __future__ import annotations

import re
from decimal import Decimal
from html import escape
from typing import NamedTuple
from urllib.parse import urlsplit

from .design_pdf import _details
from .designs import contrast
from .draft_snapshots import DraftContent, DraftSnapshot
from .invoice_words import amount_of, day_of, name_of, sums_of
from .invoicing import money
from .payment_methods import LINK, PaymentMethod, https_url
from .templates import STANDARD_ID, registry

INK, MUTED, RULE, SOFT, PAPER = "#16191D", "#5B636D", "#E3E6EA", "#F4F5F7", "#FFFFFF"
ITEM_PX, TOTAL_PX = 15, 30  # the total due stands about twice as large as an item's amount
SHOWN_ITEMS = 50  # a saved invoice has no more. With 200 characters each they stay far below what Gmail cuts off (102 KB).
SHOWN_WORDS = 300
HOST = re.compile(r"(?:[a-z0-9](?:[a-z0-9-]{0,62})\.)+[a-z][a-z0-9-]{1,23}(?::[0-9]{1,5})?")
FONT = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"
TABLE = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"'


class Summary(NamedTuple):
    html: str  # one table, to stand inside a white part of a message
    text: str


class Ways(NamedTuple):
    html: str
    text: str
    buttons: int  # the first email shows the invoice's own pages, so it adds this part only for its buttons


class Owed(NamedTuple):
    """What the person recorded as paid, and what is left. Both come from the database."""
    paid: Decimal
    balance: Decimal


class PayLink(NamedTuple):
    url: str
    host: str  # shown beside the button, so the client sees where it leads


def pay_link(code: str | None) -> PayLink | None:
    """A link a client may be sent to: https, a plain host name, nobody's sign-in inside it."""
    if not code or https_url(code) != code:
        return None
    try:
        parts = urlsplit(code)
        host = parts.netloc.lower()
        port = parts.port
    except ValueError:
        return None
    if parts.scheme.lower() != "https" or parts.username is not None or parts.password is not None or not HOST.fullmatch(host):
        return None
    if "\\" in code or port not in (None, 443):
        return None
    return PayLink(code, host.removesuffix(":443").removeprefix("www."))


def accent_of(draft: DraftContent) -> str:
    """The color of the invoice's own design when it reads on white. The Standard invoice gets Vayad's ink."""
    look = draft.presentation
    if look is None:
        return INK
    if look.design is not None:
        choices = [look.design.palette.primary, look.design.palette.ink]
    elif look.catalog_template is not None and look.catalog_template.id != STANDARD_ID:
        choices = [registry.designs[look.catalog_template.id].accent]
    else:
        choices = []
    return next((color.upper() for color in choices if contrast(color, PAPER) >= 4.5), INK)


def seller_of(draft: DraftContent) -> str:
    label = draft.presentation.sender_label if draft.presentation else ""
    return ((draft.sender.name if draft.sender else "") or label).strip()


def _short(value: str, limit: int) -> str:
    value = value.strip()
    return value if len(value) <= limit else value[:limit - 1].rstrip() + "…"


def _lines(value: str) -> str:
    return escape(value).replace("\n", "<br>")


def _row(label: str, value: str, *, strong: bool = False) -> str:
    weight = "600" if strong else "400"
    return (f'<tr><td style="padding:3px 12px 3px 0;color:{MUTED};font-size:14px;line-height:20px">{escape(label)}</td>'
            f'<td align="right" style="padding:3px 0;color:{INK};font-size:{ITEM_PX}px;line-height:20px;font-weight:{weight};white-space:nowrap">'
            f'{escape(value)}</td></tr>')


def _button(link: PayLink, name: str, accent: str) -> str:
    # Quieter than the message's one dark button: the same shape, with a border instead of a fill.
    return (f'<div style="padding:10px 0 0"><a href="{escape(link.url)}" rel="noopener noreferrer" style="display:inline-block;padding:10px 18px;'
            f'border:1.5px solid {accent};border-radius:12px;background:{PAPER};color:{accent};font-size:15px;line-height:22px;font-weight:600;'
            f'text-decoration:none"><span dir="auto">{escape("Pay with " + name)}</span></a></div>'
            f'<div style="padding:6px 0 0;color:{MUTED};font-size:13px;line-height:18px;word-break:break-all">Opens {escape(link.host)}</div>')


def _method(method: PaymentMethod, accent: str, pdf: str) -> tuple[str, str]:
    link = pay_link(method.code)
    details = method.details.strip()
    html = f'<div dir="auto" style="color:{INK};font-size:15px;line-height:22px;font-weight:600">{escape(method.name)}</div>'
    text = [method.name + (":" if details else "")]
    if details:
        html += f'<div dir="auto" style="color:{MUTED};font-size:14px;line-height:21px;word-break:break-word">{_lines(details)}</div>'
        text.append(details)
    if link:
        html += _button(link, method.name, accent)
        text.append(f"Pay with {method.name}: {link.url}")
    elif method.code:
        note = f"The code to scan for {method.name} is on {pdf}."
        html += f'<div style="padding:4px 0 0;color:{MUTED};font-size:13px;line-height:18px"><span dir="auto">{escape(note)}</span></div>'
        text.append(note)
    return html, "\n".join(text)


def payment_ways(draft: DraftContent, *, pdf: str = "the PDF of the invoice") -> Ways | None:
    """ "How to pay": each saved way with its details, and a button for each one that is a secure link."""
    accent = accent_of(draft)
    if draft.payment_methods:
        blocks = [_method(method, accent, pdf) for method in draft.payment_methods[:3]]
    elif words := _short(draft.payment_instructions or "", SHOWN_WORDS):
        found = LINK.search(words)
        link = pay_link(https_url(found[0])) if found else None
        html = f'<div dir="auto" style="color:{MUTED};font-size:14px;line-height:21px;word-break:break-word">{_lines(words)}</div>'
        if link:
            html += _button(link, "this link", accent)
        blocks = [(html, words)]
    else:
        return None
    cells = "".join(f'<tr><td style="padding:{12 if at else 8}px 0 0">{html}</td></tr>' for at, (html, _) in enumerate(blocks))
    title = f'<tr><td style="color:{accent};font-size:12px;line-height:16px;font-weight:700;letter-spacing:.08em;text-transform:uppercase">How to pay</td></tr>'
    return Ways(f'{TABLE} style="{FONT}">{title}{cells}</table>', "How to pay\n" + "\n\n".join(text for _, text in blocks),
                sum(html.count("<a ") for html, _ in blocks))


def _items(snapshot: DraftSnapshot, digits: int) -> tuple[str, list[str]]:
    invoice, html, text = snapshot.content.invoice, "", []
    rows = list(zip(invoice.items, snapshot.totals.lines, strict=True))
    for number, (line, total) in enumerate(rows[:SHOWN_ITEMS], 1):
        price, amount = amount_of(line.unit_price, digits), amount_of(total.total, digits)
        detail = ", ".join(filter(None, (f"{line.quantity} × {price}", _details(line, digits))))
        html += (f'<tr><td dir="auto" style="padding:10px 12px 10px 0;border-bottom:1px solid {RULE};vertical-align:top;word-break:break-word">'
                 f'<div dir="auto" style="color:{INK};font-size:{ITEM_PX}px;line-height:21px;font-weight:600">{escape(line.description)}</div>'
                 f'<div style="color:{MUTED};font-size:13px;line-height:19px">{escape(detail)}</div></td>'
                 f'<td align="right" style="padding:10px 0;border-bottom:1px solid {RULE};vertical-align:top;color:{INK};font-size:{ITEM_PX}px;'
                 f'line-height:21px;white-space:nowrap">{amount}</td></tr>')
        text.append(f"{number}. {line.description}: {detail} = {amount}")
    more = len(rows) - SHOWN_ITEMS
    if more > 0:
        note = f"{more} more {'line' if more == 1 else 'lines'} on the invoice."
        html += f'<tr><td colspan="2" style="padding:10px 0;color:{MUTED};font-size:13px;line-height:19px">{note}</td></tr>'
        text.append(note)
    return html, text


def summarize(snapshot: DraftSnapshot, owed: Owed | None = None, *, pdf: str = "the PDF of the invoice") -> Summary:
    """The saved invoice for a message. `owed` is given when the person recorded a payment."""
    draft, totals = snapshot.content, snapshot.totals
    invoice, currency, accent = draft.invoice, draft.invoice.currency, accent_of(draft)
    digits = len(totals.total.partition(".")[2])

    def of(value: str | Decimal) -> str:
        return f"{currency} {amount_of(str(value), digits)}"

    seller, client = seller_of(draft), ((draft.customer.name if draft.customer else "") or draft.client_name).strip()
    facts = [("Bill to", client)] if client else []
    facts += [("Invoice date", day_of(invoice.issue_date)), ("Due date", day_of(invoice.due_date))]
    sums = [(label, ("-" if label == "Discount" else "") + of(value)) for label, value in sums_of(draft, totals)]
    part_paid = owed is not None and owed.paid > 0
    if owed is not None and part_paid:
        sums += [("Total", of(totals.total)), ("Paid", "-" + of(money(owed.paid, currency)))]
    due_label, due = ("Balance due", of(money(owed.balance, currency))) if owed is not None and part_paid else ("Total due", of(totals.total))
    # A longer amount is set smaller, so it stays on one line of a 320-pixel phone.
    size = next((px for px, room in ((TOTAL_PX, 13), (26, 15), (22, 18)) if len(due) <= room), 18)
    items, item_text = _items(snapshot, digits)
    ways = payment_ways(draft, pdf=pdf)
    head = (f'<div dir="auto" style="color:{accent};font-size:20px;line-height:26px;font-weight:700;word-break:break-word">{escape(seller)}</div>'
            if seller else "")
    fact_rows = "".join(
        f'<tr><td style="padding:2px 12px 2px 0;color:{MUTED};font-size:14px;line-height:20px;white-space:nowrap;vertical-align:top">{escape(label)}</td>'
        f'<td dir="auto" align="right" style="padding:2px 0;color:{INK};font-size:14px;line-height:20px;word-break:break-word">{escape(value)}</td></tr>'
        for label, value in facts)
    html = f"""{TABLE} style="{FONT};background:{PAPER}">
<tr><td style="padding:0 0 14px;border-bottom:2px solid {accent}">{head}
<div dir="auto" style="padding:2px 0 0;color:{MUTED};font-size:14px;line-height:20px;word-break:break-word">{escape(name_of(draft))}</div></td></tr>
<tr><td style="padding:12px 0 4px">{TABLE}>{fact_rows}</table></td></tr>
<tr><td style="padding:8px 0 0">{TABLE}>
<tr><td style="padding:0 0 6px;border-bottom:1px solid {RULE};color:{MUTED};font-size:12px;line-height:16px;font-weight:700;letter-spacing:.08em;text-transform:uppercase">Item</td>
<td align="right" style="padding:0 0 6px;border-bottom:1px solid {RULE};color:{MUTED};font-size:12px;line-height:16px;font-weight:700;letter-spacing:.08em;text-transform:uppercase">Amount</td></tr>
{items}</table></td></tr>
<tr><td style="padding:10px 0 0">{TABLE}>{"".join(_row(label, value) for label, value in sums)}</table></td></tr>
<tr><td style="padding:12px 0 0">{TABLE} style="background:{SOFT};border-radius:12px"><tr><td style="padding:14px">
<div style="color:{MUTED};font-size:12px;line-height:16px;font-weight:700;letter-spacing:.08em;text-transform:uppercase">{due_label}</div>
<div style="color:{INK};font-size:{size}px;line-height:{size + 6}px;font-weight:700">{escape(due)}</div>
</td></tr></table></td></tr>
{f'<tr><td style="padding:20px 0 0">{ways.html}</td></tr>' if ways else ""}</table>"""
    text = "\n".join([
        *filter(None, (seller, name_of(draft))), *(f"{label}: {value}" for label, value in facts), "", *item_text, "",
        *(f"{label}: {value}" for label, value in sums), f"{due_label}: {due}", *(["", ways.text] if ways else [])])
    return Summary(html, text)
