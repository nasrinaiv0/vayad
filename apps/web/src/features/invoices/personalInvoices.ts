import type {components} from '../../schema';
import {isArrayOf, isObject, isString, nullable, type Guard} from '../../lib/api';
import {localToday} from '../../lib/format';
import {isDraftCurrency} from '../../lib/markets';
import {isUuid, personalRequest} from '../../lib/personalRecords';

export type ListedInvoice = components['schemas']['ListedInvoice'];
type InvoicePage = components['schemas']['InvoicePage'];
export type InvoiceState = ListedInvoice['state'];

/** The choices above the list. "Due" is everything that is still open, so what is late is part of it. */
export const INVOICE_VIEWS = ['all', 'due', 'overdue', 'paid', 'archived'] as const;
export type InvoiceView = typeof INVOICE_VIEWS[number];

const STATES: ReadonlySet<unknown> = new Set<InvoiceState>(['due', 'partly_paid', 'overdue', 'paid', 'archived', 'nothing_to_pay']);
const isDay = (value: unknown) => isString(value) && /^\d{4}-\d{2}-\d{2}$/.test(value);
const isAmount = (value: unknown) => isString(value) && /^\d{1,17}(\.\d{1,4})?$/.test(value);
const isListed = (value: unknown): value is ListedInvoice => isObject(value) && isUuid(value.id) && isUuid(value.root_id) &&
  nullable(isString)(value.number) && nullable(isUuid)(value.client_id) && isString(value.client_name) && isDay(value.issue_date) && isDay(value.due_date) &&
  isDraftCurrency(value.currency) && isAmount(value.total) && isAmount(value.balance) && STATES.has(value.state) && isString(value.saved_at);
const isPage: Guard<InvoicePage> = (value): value is InvoicePage => isObject(value) && isArrayOf(value.invoices, isListed) && nullable(isUuid)(value.next);

/** 50 at a time, newest first. The service looks for the words in the client's name and the invoice number. */
export function listInvoices(owner: string, {view, find, after}: {view: InvoiceView; find: string; after: string | null}, signal: AbortSignal): Promise<InvoicePage> {
  const asked = new URLSearchParams({today: localToday(), state: view === 'due' ? 'open' : view});
  if (find) asked.set('find', find);
  if (after) asked.set('after', after);
  return personalRequest(owner, '/api/v1/personal/invoices?' + asked.toString(), 'GET', isPage, signal);
}
