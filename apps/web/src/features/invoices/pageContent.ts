import type {Draft, TotalsState} from '../../lib/draft';
import {termsLabel} from '../../lib/draft';
import type {SnapshotFields} from '../../lib/snapshotFields';
import type {PremiumContent} from '../design/PremiumInvoice';
import {printedAmount, printedDay, printedTotal} from '../design/printed';

/** The open invoice as the design carousel draws it, so people choose between pages with their own client and items on them. */
export function pageContent({draft, fields, due, totals, logo}: {
  draft: Draft; fields: SnapshotFields; due: string; totals: TotalsState; logo: string | null;
}): PremiumContent {
  const {currency} = draft, {sender, presentation} = fields;
  const ready = totals.status === 'ready' ? totals.totals : null;
  const inclusive = draft.lines.some(line => line.tax_inclusive);
  const amount = (value: string | undefined) => printedTotal(currency, value ?? null);
  const unlessZero = (value: string | undefined) => Number(value) ? amount(value) : null;
  return {
    seller: {name: sender?.name || presentation?.sender_label || 'Your business', tagline: presentation?.tagline ?? '', category: '',
      email: sender?.email ?? '', phone: sender?.phone ?? '', address: sender?.address ?? '', website: sender?.website ?? '', taxId: sender?.tax_id ?? '',
      logo, payment: '', methods: []},
    fields, client: draft.clientName, number: fields.draft_number || 'DRAFT', issueDate: printedDay(draft.issueDate), dueDate: printedDay(due),
    terms: draft.printedTerms ?? termsLabel(draft.termsDays), currency, notes: draft.notes, draft: true,
    lines: draft.lines.map((line, i) => ({description: line.description || 'Item ' + (i + 1), detail: line.unit ? 'per ' + line.unit : '', quantity: line.quantity,
      unitPrice: printedAmount(currency, line.unit_price) ?? '', amount: printedAmount(currency, ready?.lines[i]?.total ?? null) ?? '—'})),
    subtotal: amount(ready?.subtotal), discount: unlessZero(ready?.discount_total), beforeTax: inclusive ? amount(ready?.taxable_total) : null,
    tax: unlessZero(ready?.tax_total), total: amount(ready?.total),
  };
}
