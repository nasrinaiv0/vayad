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
from .draft_snapshots import DraftContent, DraftSnapshot
from .invoice_words import amount_of, day_of, name_of, sums_of, title_of
from .invoicing import money
from .mail_look import TABLE, Look, Picture, button, code_picture, head, logo_picture, look_of
from .payment_methods import LINK, MAX_METHODS, PaymentMethod, https_url

ITEM_PX, TOTAL_PX = 15, 30  # the total due stands about twice as large as an item's amount
SHOWN_ITEMS = 50  # a saved invoice has no more. With 200 characters each they stay below what Gmail cuts off (102 KB).
SHOWN_WORDS = 300
BESIDE = 26  # letters of the title and the number that fit on one line of a phone
LONG_AMOUNT = 13
HOST = re.compile(r"(?:[a-z0-9](?:[a-z0-9-]{0,62})\.)+[a-z][a-z0-9-]{1,23}(?::[0-9]{1,5})?")
LABEL = "font-size:12px;line-height:16px;font-weight:700;letter-spacing:.07em;text-transform:uppercase"
STRETCH = '<span style="display:inline-block;width:100%;height:0"></span>'  # justified text only stretches lines that are not the last
SCAN = "Scan with your phone"


class Ways(NamedTuple):
    html: str  # a heading and one card for each way to pay
    text: str
    pictures: list[Picture]


class Summary(NamedTuple):
    look: Look
    head: str
    html: str  # table rows from edge to edge of the message: the invoice and what is due
    text: str
    ways: Ways | None
    headline: str  # what is due and when, for the list of messages
    pictures: list[Picture]  # the logo and the payment codes


class Owed(NamedTuple):
    """What the person recorded as paid, and what is left. Both come from the database."""
    paid: Decimal
    balance: Decimal


class PayLink(NamedTuple):
    url: str
    host: str  # shown under the button, so the client sees where it leads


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


def seller_of(draft: DraftContent) -> str:
    label = draft.presentation.sender_label if draft.presentation else ""
    return ((draft.sender.name if draft.sender else "") or label).strip()


def message_head(draft: DraftContent, look: Look) -> tuple[str, list[Picture]]:
    logo = logo_picture(draft, look)
    return head(look, seller_of(draft), logo), [logo] if logo else []


def _short(value: str, limit: int) -> str:
    value = value.strip()
    return value if len(value) <= limit else value[:limit - 1].rstrip() + "…"


def _lines(value: str) -> str:
    return escape(value).replace("\n", "<br>")


# ---- How to pay ------------------------------------------------------------------------------------

def _link(link: PayLink, name: str, look: Look) -> str:
    return (f'<div style="padding:12px 0 0">{button(link.url, "Pay with " + name, look)}</div>'
            f'<div style="padding:6px 0 0;color:{look.muted};font-size:13px;line-height:18px;word-break:break-all">Opens {escape(link.host)}</div>')


def _card(words: str, look: Look, code: Picture | None = None, name: str = "") -> str:
    if code:
        # Beside the words where there is room, under them on a phone. Justified text puts the two at the ends of a line.
        words = (f'<div style="font-size:0;line-height:0;text-align:justify"><div style="display:inline-block;width:100%;max-width:320px;'
                 f'padding:0 0 16px;vertical-align:top;font-size:14px;line-height:21px;text-align:left">{words}</div> '
                 f'<div style="display:inline-block;width:{code.width + 2}px;max-width:100%;vertical-align:top">'
                 f'{code.tag(f"QR code to pay with {name}", look, f"max-width:100%;height:auto;border:1px solid {look.hairline};border-radius:8px;background:#FFFFFF")}'
                 f'<div style="padding:8px 0 0;color:{look.muted};font-size:12px;line-height:16px;text-align:center">{SCAN}</div></div> '
                 f'{STRETCH}</div>')
    return (f'<tr><td style="padding:12px 0 0"><div style="padding:18px;border:1px solid {look.hairline};border-radius:12px">'
            f'{words}</div></td></tr>')


def _method(method: PaymentMethod, number: int, look: Look, pdf: str) -> tuple[str, str, Picture | None]:
    link, details = pay_link(method.code), method.details.strip()
    # A web address that gets no button gets no code here either.
    code = code_picture(method.code, number) if method.code and (link or not method.code.lower().startswith("http")) else None
    html = f'<div dir="auto" style="text-align:left;font-size:16px;line-height:22px;font-weight:700;word-break:break-word">{escape(method.name)}</div>'
    text = [method.name + (":" if details else "")]
    if details:
        html += (f'<div dir="auto" style="padding:2px 0 0;text-align:left;color:{look.muted};font-size:14px;line-height:21px;word-break:break-word">'
                 f'{_lines(details)}</div>')
        text.append(details)
    note = f"The code to scan for {method.name} is on {pdf}."
    if link:
        html += _link(link, method.name, look)
        text.append(f"Pay with {method.name}: {link.url}")
    elif method.code:
        text.append(note)
        if code is None:
            html += f'<div dir="auto" style="padding:4px 0 0;text-align:left;color:{look.muted};font-size:13px;line-height:18px">{escape(note)}</div>'
    return _card(html, look, code, method.name), "\n".join(text), code


def payment_ways(draft: DraftContent, look: Look, *, pdf: str = "the PDF of the invoice") -> Ways | None:
    """ "How to pay": a card for each saved way, with a button for a secure link and the code to scan."""
    if draft.payment_methods:
        cards = [_method(method, number, look, pdf) for number, method in enumerate(draft.payment_methods[:MAX_METHODS], 1)]
    elif words := _short(draft.payment_instructions or "", SHOWN_WORDS):
        found = LINK.search(words)
        link = pay_link(https_url(found[0])) if found else None
        html = f'<div dir="auto" style="text-align:left;font-size:15px;line-height:23px;word-break:break-word">{_lines(words)}</div>'
        cards = [(_card(html + (_link(link, "this link", look) if link else ""), look), words, None)]
    else:
        return None
    title = f'<tr><td style="color:{look.accent};{LABEL}">How to pay</td></tr>'
    return Ways(f'{TABLE}>{title}{"".join(html for html, _, _ in cards)}</table>', "How to pay\n" + "\n\n".join(text for _, text, _ in cards),
                [code for _, _, code in cards if code])


# ---- The invoice -----------------------------------------------------------------------------------

def _items(snapshot: DraftSnapshot, look: Look, digits: int) -> tuple[str, list[str]]:
    invoice, text = snapshot.content.invoice, []
    ground, ink, line_color = look.table
    side = f"border-bottom:1px solid {look.hairline};vertical-align:top"
    top = f'bgcolor="{ground}" style="background:{ground};color:{ink};border-top:1px solid {line_color};border-bottom:1px solid {line_color};{LABEL};'
    html = (f'<tr><th class="l" scope="col" align="left" {top}padding:11px 12px 11px 28px">Item</th>'
            f'<th class="r" scope="col" width="1%" align="right" {top}padding:11px 28px 11px 0;white-space:nowrap">Amount ({escape(invoice.currency)})</th></tr>')
    rows = list(zip(invoice.items, snapshot.totals.lines, strict=True))
    for number, (line, total) in enumerate(rows[:SHOWN_ITEMS], 1):
        price, amount = amount_of(line.unit_price, digits), amount_of(total.total, digits)
        detail = ", ".join(filter(None, (f"{line.quantity} × {price}", _details(line, digits))))
        small = ";font-size:13px" if len(amount) > LONG_AMOUNT else ""
        html += (f'<tr><td class="l" style="padding:13px 12px 13px 28px;{side};word-break:break-word">'
                 f'<div dir="auto" style="text-align:left;font-weight:600">{escape(line.description)}</div>'
                 f'<div style="color:{look.muted};font-size:13px;line-height:19px">{escape(detail)}</div></td>'
                 f'<td class="r" align="right" style="padding:13px 28px 13px 0;{side};white-space:nowrap{small}">{amount}</td></tr>')
        text.append(f"{number}. {line.description}: {detail} = {amount}")
    more = len(rows) - SHOWN_ITEMS
    if more > 0:
        note = f"{more} more {'line' if more == 1 else 'lines'} on the invoice."
        html += f'<tr><td class="g" colspan="2" style="padding:12px 28px;{side};color:{look.muted};font-size:13px;line-height:19px">{note}</td></tr>'
        text.append(note)
    return (f'<table width="100%" cellpadding="0" cellspacing="0" border="0" style="font-size:{ITEM_PX}px;line-height:21px;'
            f'font-variant-numeric:tabular-nums">{html}</table>'), text


def _due(look: Look, label: str, amount: str, day: str) -> str:
    """The figure that matters, with its date beside it. On a phone the date goes under it."""
    ground, ink, line = look.total
    # A longer amount is set smaller, so it stays on one line of a 320-pixel phone. A wide window gives it its full size back.
    size = next((px for px, room in ((TOTAL_PX, 13), (26, 15), (22, 18)) if len(amount) <= room), 18)

    def part(name: str, value: str, px: int, wide: str = "") -> str:
        return (f'<div style="display:inline-block;vertical-align:baseline;padding:6px 0;text-align:left;font-size:14px"><div style="{LABEL}">{name}</div>'
                f'<div{wide} style="padding:4px 0 0;font-size:{px}px;line-height:{px + 6}px;font-weight:700;white-space:nowrap">{escape(value)}</div></div>')
    return (f'<tr><td class="g" bgcolor="{ground}" style="padding:14px 28px 12px;background:{ground};color:{ink};border-top:1px solid {line};'
            f'border-bottom:1px solid {line};font-size:0;line-height:0;text-align:justify;font-variant-numeric:tabular-nums">'
            f'{part(label, amount, size, ' class="t"' if size < TOTAL_PX else "")} {part("Due date", day, 17)} {STRETCH}</td></tr>')


def summarize(snapshot: DraftSnapshot, owed: Owed | None = None, *, pdf: str = "the PDF of the invoice") -> Summary:
    """The saved invoice for a message. `owed` is given when the person recorded a payment."""
    draft, totals = snapshot.content, snapshot.totals
    invoice, currency, look = draft.invoice, draft.invoice.currency, look_of(draft)
    digits = len(totals.total.partition(".")[2])

    def of(value: str | Decimal) -> str:
        return f"{currency} {amount_of(str(value), digits)}"

    seller, client = seller_of(draft), ((draft.customer.name if draft.customer else "") or draft.client_name).strip()
    issued, day = day_of(invoice.issue_date), day_of(invoice.due_date)
    sums = [(label, ("-" if label == "Discount" else "") + of(value)) for label, value in sums_of(draft, totals)]
    due_label, due = "Total due", of(totals.total)
    if owed is not None and owed.paid > 0:
        sums += [("Total", of(totals.total)), ("Paid", "-" + of(money(owed.paid, currency)))]
        due_label, due = "Balance due", of(money(owed.balance, currency))
    items, item_text = _items(snapshot, look, digits)
    top, logo = message_head(draft, look)
    ways = payment_ways(draft, look, pdf=pdf)

    def fact(label: str, value: str, side: str) -> str:
        wrap = "word-break:break-word" if side == "left" else "white-space:nowrap"
        return (f'<td valign="top" align="{side}" style="padding:16px 0 0"><div style="color:{look.muted};font-size:13px;line-height:18px">{label}</div>'
                f'<div dir="auto" style="text-align:{side};font-size:15px;line-height:21px;font-weight:600;{wrap}">{escape(value)}</div></td>')
    title, code = title_of(draft), draft.draft_number or ""
    number = f'<span dir="auto" style="font-size:15px;line-height:21px;font-weight:700;word-break:break-word">{escape(code)}</span>'
    # A short number stands across from the title. A long one goes under it.
    beside = bool(code) and len(title) + len(code) <= BESIDE
    aside, under = (number, "") if beside else ("", f'<tr><td colspan="2" style="padding:4px 0 0">{number}</td></tr>' if code else "")
    sum_rows = "".join(
        f'<tr><td align="right" style="padding:4px 0;color:{look.muted};font-size:14px;line-height:20px">{escape(label)}</td>'
        f'<td align="right" width="1%" style="padding:4px 0 4px 24px;font-size:{13 if len(value) > LONG_AMOUNT + 5 else ITEM_PX}px;line-height:20px;white-space:nowrap">{escape(value)}</td></tr>'
        for label, value in sums)
    top_line = f"border-top:1px solid {look.hairline}"
    html = f"""<tr><td class="g" style="padding:0 28px 20px">{TABLE}><tr>
<td {'' if beside else 'colspan="2" '}valign="bottom" style="padding:20px 0 0;{top_line};color:{look.accent};font-family:{look.display};font-size:26px;line-height:32px;font-weight:700"><span dir="auto">{escape(title)}</span></td>
{f'<td align="right" valign="bottom" style="padding:20px 0 3px 16px;{top_line}">{aside}</td>' if beside else ""}</tr>{under}
<tr>{fact("Bill to", client, "left") if client else "<td></td>"}{fact("Invoice date", issued, "right")}</tr></table></td></tr>
<tr><td>{items}</td></tr>
<tr><td class="g" style="padding:12px 28px 16px;font-variant-numeric:tabular-nums">{TABLE}>{sum_rows}</table></td></tr>
{_due(look, due_label, due, day)}"""
    text = "\n".join([
        *filter(None, (seller, name_of(draft))), *([f"Bill to: {client}"] if client else []), f"Invoice date: {issued}", f"Due date: {day}", "",
        *item_text, "", *(f"{label}: {value}" for label, value in sums), f"{due_label}: {due}"])
    return Summary(look, top, html, text, ways, f"{due} due {day}. {name_of(draft)}" + (f" from {seller}" if seller else ""),
                   logo + (ways.pictures if ways else []))
