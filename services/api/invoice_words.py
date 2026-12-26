"""What an invoice is called, wherever a person reads it: on the page, in an email, as a file."""
from __future__ import annotations

import re
from datetime import date
from decimal import Decimal

from .draft_snapshots import DraftContent
from .invoicing import InvoiceTotals

TITLE = "Invoice"
ONE_LINE = 10
"""Longer titles go on two lines, where they can stay large."""
LETTER = .82
"""Room one capital needs, in font sizes. Measured on the three display faces, with a little to spare."""
TITLE_SIZE, TITLE_ROOM = 4.2, 28.0


def title_of(draft: DraftContent) -> str:
    """The person's own title, such as "Tax invoice". It is printed as they wrote it."""
    return draft.document_title or TITLE


def name_of(draft: DraftContent) -> str:
    return f"{title_of(draft)} {draft.draft_number}" if draft.draft_number else title_of(draft)


def file_name(draft: DraftContent) -> str:
    number = re.sub(r"[^A-Za-z0-9_-]+", "-", draft.draft_number or "").strip("-")[:40]
    return f"invoice-{number}.pdf" if number else "invoice.pdf"


def day_of(value: date | None) -> str:
    return "—" if value is None else f"{value:%b} {value.day}, {value.year}"


def amount_of(value: str, digits: int) -> str:
    whole = Decimal(value)
    exponent = whole.as_tuple().exponent
    return f"{whole:,.{max(digits, -exponent if isinstance(exponent, int) else 0)}f}"


def sums_of(draft: DraftContent, totals: InvoiceTotals) -> list[tuple[str, str]]:
    """What stands above the total, in the order and with the names of the screen. An amount of nothing is left out."""
    inclusive = any(line.tax_inclusive for line in draft.invoice.items)
    return [("Subtotal", totals.subtotal), *([("Discount", totals.discount_total)] if Decimal(totals.discount_total) else []),
            *([("Subtotal before tax", totals.taxable_total)] if inclusive else []),
            *([("Tax (included where marked)" if inclusive else "Tax", totals.tax_total)] if Decimal(totals.tax_total) else [])]


def title_lines(title: str) -> tuple[list[str], float]:
    """The lines of a printed title and their size in page-width units. `titleLines` in documentTitle.ts does the same."""
    words = title.split()
    lines = [" ".join(words)]
    if len(lines[0]) > ONE_LINE and len(words) > 1:
        breaks = [(" ".join(words[:at]), " ".join(words[at:])) for at in range(1, len(words))]
        lines = list(min(breaks, key=lambda pair: max(map(len, pair))))
    return lines, min(TITLE_SIZE, TITLE_ROOM / (max(map(len, lines)) * LETTER))
