"""The reminder a client receives: the person's own words, the invoice it is about, and one main button."""
from datetime import date
from html import escape

from .invoice_summary import Summary
from .invoice_words import day_of
from .mail_look import STANDARD, button, card, closing_band, head, message, written
from .mailbox_send import OutgoingMail

BUTTON = "Choose when to pay"


def compose_reminder(*, business: str, address: str, to: str, subject: str, message_id: str, label: str, amount: str,
                     due_date: date, words: str, link: str, summary: Summary | None = None) -> OutgoingMail:
    """Everything a person typed is escaped, and nothing is loaded from the web.

    With the saved invoice, it stands between the words and the button, in its own design,
    and the ways to pay follow. Without it, one line says what is owed.
    """
    # Reminders set up before 26 December 2026 may have kept the word "Estimate" where there was no number.
    name = "Invoice" if label.lower() in ("estimate", "invoice") else label if label.lower().startswith("invoice ") else f"Invoice {label}"
    headline = f"{name}: {amount}, due {day_of(due_date)}"
    closing = f"Sent automatically for {business} with Vayad. Reply to this email to reach them, or to stop these reminders."
    look = summary.look if summary else STANDARD
    choose = f'<tr><td class="g" style="padding:24px 28px 28px">{button(link, BUTTON, look, filled=True)}</td></tr>'
    rows = [summary.head if summary else head(look, business, None),
            written(words),
            summary.html if summary else f'<tr><td class="g" style="padding:0 28px;font-size:16px;line-height:24px;font-weight:600">{escape(headline)}</td></tr>',
            choose]
    if summary and summary.ways:
        rows.append(f'<tr><td class="g" style="padding:0 28px 28px">{summary.ways.html}</td></tr>')
    html = message(look, title=subject, preheader=summary.headline if summary else headline, content=card(look, "".join(rows) + closing_band(look)),
                   closing=escape(closing))
    ways = [summary.ways.text] if summary and summary.ways else []
    text = "\n\n".join([words, summary.text if summary else headline, f"{BUTTON}: {link}", *ways, closing]) + "\n"
    return OutgoingMail(business, address, to, f"Re: {subject}", html, text, [picture.file for picture in summary.pictures] if summary else [],
                        answers=message_id)
