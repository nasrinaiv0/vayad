import {ApiError, hasFields, isArrayOf, isObject, isString, nullable} from '../../../lib/api';
import {localToday} from '../../../lib/format';
import {assertPersonalSession, isUuid, personalRequest} from '../../../lib/personalRecords';
import type {components} from '../../../schema';
import {workspace} from '../../../utils/supabase/client';
import {cardOf, isContact, type ClientCard} from '../../clients/contacts';
import type {Scope} from '../collection';

export type ListedInvoice = components['schemas']['ListedInvoice'];
type InvoicePage = components['schemas']['InvoicePage'];

const STATES: ReadonlySet<unknown> = new Set<ListedInvoice['state']>(['due', 'partly_paid', 'overdue', 'paid', 'archived', 'nothing_to_pay']);
const isDay = (value: unknown) => isString(value) && /^\d{4}-\d{2}-\d{2}$/.test(value);
const isInvoice = (value: unknown): value is ListedInvoice => hasFields(value, {id: isUuid, root_id: isUuid, number: nullable(isString), client_id: nullable(isUuid),
  client_name: isString, issue_date: isDay, due_date: isDay, currency: isString, total: isString, balance: isString, state: state => STATES.has(state), saved_at: isString});
const isPage = (value: unknown): value is InvoicePage => isObject(value) && isArrayOf(value.invoices, isInvoice) &&
  (value.next === null || (isUuid(value.next) && value.invoices.length > 0));

/** 50 invoices a page. More than a thousand unpaid ones are not started at once. */
const MOST_PAGES = 20;

/** Every unpaid invoice of the account, also the overdue ones. */
async function unpaidInvoices(owner: string, signal: AbortSignal): Promise<ListedInvoice[]> {
  const found = new Map<string, ListedInvoice>();
  let after: string | null = null;
  for (let page = 0; page < MOST_PAGES; page++) {
    const answer: InvoicePage = await personalRequest(owner, `/api/v1/personal/invoices?state=open&today=${localToday()}${after ? `&after=${after}` : ''}`, 'GET', isPage, signal);
    for (const invoice of answer.invoices) found.set(invoice.root_id, invoice);
    after = answer.next;
    if (!after) break;
  }
  return [...found.values()];
}

const COLUMNS = 'id,name,email,phone,messenger,instagram,telegram,channel,opted_out', AT_ONCE = 50;
/** These clients with every way to reach them. */
async function cardsOf(owner: string, ids: readonly string[], signal: AbortSignal): Promise<ReadonlyMap<string, ClientCard>> {
  const cards = new Map<string, ClientCard>();
  for (let from = 0; from < ids.length; from += AT_ONCE) {
    const token = await assertPersonalSession(owner, signal);
    if (!workspace) throw new ApiError('Unavailable', 503);
    const {data, error}: {data: unknown; error: unknown} = await workspace.from('workspace_clients').select(COLUMNS).is('workspace_id', null)
      .in('id', ids.slice(from, from + AT_ONCE)).setHeader('Authorization', 'Bearer ' + token).abortSignal(signal);
    if (error || !isArrayOf(data, isContact)) throw new ApiError('Unavailable', 503);
    for (const row of data) cards.set(row.id, cardOf(row));
  }
  await assertPersonalSession(owner, signal);
  return cards;
}

export interface OpenInvoice {invoice: ListedInvoice; client: ClientCard | null}
/** The clients the plan is for, or one invoice by the ID of any of its saves that the list knows. */
export type Wanted = Pick<Scope, 'all_clients' | 'client_ids'> | {invoice: string};
function isWanted(wanted: Wanted): (invoice: ListedInvoice) => boolean {
  if ('invoice' in wanted) return ({id, root_id}) => id === wanted.invoice || root_id === wanted.invoice;
  const chosen = new Set(wanted.client_ids);
  return ({client_id}) => wanted.all_clients || (client_id !== null && chosen.has(client_id));
}
/** The unpaid invoices that were asked for, the earliest due date first. */
export async function openInvoicesFor(owner: string, wanted: Wanted, signal: AbortSignal): Promise<OpenInvoice[]> {
  const invoices = (await unpaidInvoices(owner, signal)).filter(isWanted(wanted));
  const cards = await cardsOf(owner, [...new Set(invoices.flatMap(({client_id}) => client_id ?? []))], signal);
  return invoices.map(invoice => ({invoice, client: cards.get(invoice.client_id ?? '') ?? null}))
    .sort((a, b) => a.invoice.due_date.localeCompare(b.invoice.due_date) || a.invoice.client_name.localeCompare(b.invoice.client_name));
}
