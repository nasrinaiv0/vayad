"""What a reminder calls the invoice, also for reminders that were set up when Vayad still said "estimate"."""
from datetime import date

import pytest

from services.api.follow_up_email import compose_reminder


@pytest.mark.parametrize(("label", "said"), [
    ("INV-0103", "Invoice INV-0103"), ("Invoice", "Invoice"), ("Estimate", "Invoice"), ("invoice 7", "invoice 7"), ("EST-7", "Invoice EST-7")])
def test_a_reminder_speaks_of_an_invoice(label: str, said: str) -> None:
    mail = compose_reminder(business="Altavera", address="a@example.test", to="b@example.test", subject="Invoice", message_id="<1@example.test>", label=label,
                            amount="PHP 224.00", due_date=date(2027, 1, 10), words="Hello", link="https://vayad.example/#pay-date/x")
    assert f"\n{said}: PHP 224.00, due Jan 10, 2027\n" in mail.text and f">{said}: PHP 224.00, due Jan 10, 2027<" in mail.html
    assert "estimate" not in (mail.text + mail.html).lower()
