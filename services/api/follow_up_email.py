"""The reminder a client receives: the person's own words, the invoice it is about, and one main button."""
from datetime import date
from html import escape

from .invoice_summary import Summary
from .invoice_words import day_of
from .mailbox_send import OutgoingMail

BUTTON = "Choose when to pay"
INK, MUTED = "#16191D", "#5B636D"


def compose_reminder(*, business: str, address: str, to: str, subject: str, message_id: str, label: str, amount: str,
                     due_date: date, words: str, link: str, summary: Summary | None = None) -> OutgoingMail:
    """Everything a person typed is escaped, and nothing is loaded from the web.

    With the saved invoice, its summary stands between the words and the button. Without it, one line says what is owed.
    """
    # Reminders set up before 26 December 2026 may have kept the word "Estimate" where there was no number.
    name = "Invoice" if label.lower() in ("estimate", "invoice") else label if label.lower().startswith("invoice ") else f"Invoice {label}"
    headline = f"{name}: {amount}, due {day_of(due_date)}"
    closing = f"Sent automatically for {business} with Vayad. Reply to this email to reach them, or to stop these reminders."
    about = (f'<div style="margin:0 0 24px;padding:20px 0 0;border-top:1px solid #E3E6EA">{summary.html}</div>' if summary
             else f'<p style="margin:0 0 24px;font-weight:600">{escape(headline)}</p>')
    html = f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>{escape(subject)}</title></head>
<body style="margin:0;padding:0;background:#EEF0F3;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#EEF0F3"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#FFFFFF;border-radius:16px"><tr>
<td style="padding:28px 24px;color:{INK};font-size:16px;line-height:25px;word-break:break-word">
<p dir="auto" style="margin:0 0 20px">{escape(words).replace(chr(10), "<br>")}</p>
{about}
<a href="{escape(link)}" style="display:inline-block;padding:12px 20px;border-radius:12px;background:{INK};color:#FFFFFF;font-weight:600;text-decoration:none">{BUTTON}</a>
</td></tr></table>
<p style="margin:0;padding:16px 12px 0;max-width:496px;color:{MUTED};font-size:13px;line-height:19px;word-break:break-word">{escape(closing)}</p>
</td></tr></table></body></html>"""
    text = f"{words}\n\n{summary.text if summary else headline}\n\n{BUTTON}: {link}\n\n{closing}\n"
    return OutgoingMail(business, address, to, f"Re: {subject}", html, text, [], answers=message_id)
