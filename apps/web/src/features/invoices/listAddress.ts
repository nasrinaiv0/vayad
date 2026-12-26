import type {InvoiceRange} from '../../lib/preferences';
import {useHash, type InvoiceFilter} from '../../lib/router';
import {INVOICE_VIEWS, type InvoiceView} from './personalInvoices';

const RANGES: readonly InvoiceRange[] = ['all', '30', '90'];
const SORTS = ['recent', 'amount', 'due'] as const;
export type InvoiceSort = typeof SORTS[number];

export interface ListAddress {status: InvoiceFilter | undefined; range: InvoiceRange; sort: InvoiceSort}

const known = <T extends string>(options: readonly T[], value: string | null | undefined) => options.find(option => option === value);

/** The choice above a person's own list. `status` in the address is the same word, and nothing stands for all. */
export const viewIn = (status: InvoiceFilter | undefined): InvoiceView => known(INVOICE_VIEWS, status) ?? 'all';
export const statusOf = (view: InvoiceView): InvoiceFilter | undefined => view === 'all' ? undefined : view;

/**
 * What the address says about the list, so Back, a reload and a bookmark all show the same rows. `usual` is the
 * period chosen in Settings. Typed words are left out on purpose: they are mostly names of clients, and a browser
 * keeps its history after logging out.
 */
export function useListAddress(status: InvoiceFilter | undefined, usual: InvoiceRange) {
  const words = new URLSearchParams(useHash().split('?')[1]);
  // A link to one status, for example from Home, counts all of it.
  const usualFor = (chosen: InvoiceFilter | undefined): InvoiceRange => chosen ? 'all' : usual;
  const address: ListAddress = {
    status,
    range: known(RANGES, words.get('range')) ?? usualFor(status),
    sort: known(SORTS, words.get('sort')) ?? 'recent',
  };

  function show(change: Partial<ListAddress>) {
    const next = {...address, ...change};
    const said = new URLSearchParams();
    if (next.status) said.set('status', next.status);
    if (next.range !== usualFor(next.status)) said.set('range', next.range);
    if (next.sort !== 'recent') said.set('sort', next.sort);
    const hash = '#invoices' + (said.toString() && '?' + said.toString());
    if (hash === window.location.hash) return;
    // The same visit with other rows: Back leaves the list instead of undoing each choice.
    window.history.replaceState(window.history.state, '', hash);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }
  return {address, show};
}
