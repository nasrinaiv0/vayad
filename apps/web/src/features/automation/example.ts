import type {Draft} from '../../lib/draft';
import {formatDate, formatMinor} from '../../lib/format';

/** One made-up invoice, so a message can be read the way a client would read it. */
export interface Example { client: string; number: string; business: string; due: string; amount: string }

export function exampleFor(draft: Draft, due: string, outstanding: number): Example {
  return {client: 'Atlas Hotel', number: 'INV-0044', business: draft.snapshot?.sender?.name.trim() || 'Your business',
    due: formatDate(due), amount: formatMinor(draft.currency, outstanding, {cents: true})};
}

/** Fill the service's own wording. A word it doesn't know stays visible instead of disappearing. */
export function fillMessage(text: string, {client, number, business, due, amount}: Example): string {
  const values: Readonly<Record<string, string>> = {client_name: client, invoice_number: number, business_name: business, due_date: due, amount_due: amount};
  return text.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (token, name: string) => values[name] ?? token);
}
