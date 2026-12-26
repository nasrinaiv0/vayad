import {formatDate, formatDecimal} from '../../lib/format';
import type {InvoiceState, ListedInvoice} from './personalInvoices';

/** What a list says about an invoice, always in words as well as in colour. */
export const STATE_WORDS: Record<InvoiceState, {label: string; tone: 'neutral' | 'positive' | 'warning' | 'danger'}> = {
  due: {label: 'Due', tone: 'neutral'}, partly_paid: {label: 'Partly paid', tone: 'warning'}, overdue: {label: 'Overdue', tone: 'danger'},
  paid: {label: 'Paid', tone: 'positive'}, archived: {label: 'Archived', tone: 'neutral'}, nothing_to_pay: {label: 'No amount', tone: 'neutral'},
};
export const isOpen = (state: InvoiceState) => state === 'due' || state === 'partly_paid' || state === 'overdue';

const DAY = 86_400_000;
/** Beyond this many days a date says more than a count. */
const COUNTED = 60;

/** When the money is due, seen from today. An invoice nobody waits for shows its own date. */
export function dueWords({state, due_date, issue_date}: Pick<ListedInvoice, 'state' | 'due_date' | 'issue_date'>, today: string): string {
  if (!isOpen(state)) return formatDate(issue_date);
  const days = Math.round((Date.parse(due_date) - Date.parse(today)) / DAY);
  if (days < -1) return `${-days} days late`;
  if (days === -1) return '1 day late';
  if (days === 0) return 'Due today';
  if (days === 1) return 'Due tomorrow';
  return days <= COUNTED ? `Due in ${days} days` : `Due ${formatDate(due_date)}`;
}

/** An amount the service hasn't worked out yet is left open. */
export type Amounts = Pick<ListedInvoice, 'state' | 'currency'> & {total: string | null; balance: string | null};
/** The whole amount, or what is left once a part is paid. */
export function amountWords({state, currency, total, balance}: Amounts): string {
  if (total === null || balance === null) return '';
  return isOpen(state) && balance !== total ? `${formatDecimal(currency, balance)} left` : formatDecimal(currency, total);
}
