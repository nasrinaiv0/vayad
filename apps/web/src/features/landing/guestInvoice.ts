import type {components} from '../../schema';
import {ApiError, isObject, postJson} from '../../lib/api';
import {addDays, isTotals} from '../../lib/draft';
import {pdfName, readPdf} from '../invoices/draftPdf';
import {guestKey, spendGuestPdf} from './guestAllowance';

export type GuestInvoice = components['schemas']['GuestInvoice'];
export type GuestReview = components['schemas']['GuestReview'];

export function reviewGuest(invoice: GuestInvoice, signal: AbortSignal) {
  const check = (value: unknown): value is GuestReview => isObject(value) &&
    value.due_date === addDays(invoice.issue_date, invoice.payment_terms_days) &&
    isTotals(value.totals, invoice.currency, invoice.items.map(() => false)) &&
    !/[1-9]/.test(value.totals.discount_total);
  return postJson('/api/v1/guest/review', invoice, check, signal);
}

/** Only a valid attachment or a confirmed conflict spends the allowance. Retry a lost response with the same key. */
export async function makeGuestPdf(invoice: GuestInvoice, signal: AbortSignal) {
  try {
    const body: components['schemas']['GuestDownload'] = {invoice, guest_id: await guestKey(signal)};
    const response = await fetch('/api/v1/guest/invoice.pdf', {
      method: 'POST', signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
      cache: 'no-store', mode: 'same-origin', redirect: 'error', credentials: 'omit',
      headers: {'Content-Type': 'application/json', Accept: 'application/pdf'}, body: JSON.stringify(body),
    });
    const file = await readPdf(response, pdfName({draft_number: invoice.number}));
    // The sheet may have closed during the asynchronous PDF checks. Keep the
    // installation key for a matching retry if there is nobody to receive it.
    signal.throwIfAborted();
    spendGuestPdf();
    return file;
  } catch (error) {
    if (error instanceof ApiError && error.status === 409) spendGuestPdf();
    throw error;
  }
}
