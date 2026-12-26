import {useMemo, useState, type RefObject} from 'react';
import {ChevronDown, Copy, EllipsisVertical, Eye, Share2} from 'lucide-react';
import {MenuButton} from '../../components/ui/MenuButton';
import {EmptyState, Icon, SearchField} from '../../components/ui/primitives';
import {useToast} from '../../components/ui/Toast';
import {addDays} from '../../lib/draft';
import {formatDate, formatMinor, minorToDecimal} from '../../lib/format';
import {useMediaQuery, WIDE} from '../../lib/media';
import {usePreferences} from '../../lib/preferences';
import type {InvoiceFilter, Route} from '../../lib/router';
import type {DemoInvoice} from '../../lib/workspace';
import {ShareDialog} from '../share/ShareDialog';
import {invoiceShareText, paperFor} from './InvoiceDetail';
import type {InvoiceListPosition} from './InvoiceList';
import {InvoicePaper} from './InvoicePaper';
import {InvoiceRow} from './InvoiceRow';
import type {InvoiceSort, ListAddress} from './listAddress';

type Filter = 'all' | InvoiceFilter;

function matches(invoice: DemoInvoice, filter: Filter) {
  if (filter === 'issued') return invoice.lifecycle === 'issued';
  if (filter === 'partially_paid') return invoice.lifecycle === 'issued' && invoice.payment_status === 'partially_paid';
  if (filter === 'overdue') return invoice.lifecycle === 'issued' && invoice.overdue;
  if (filter === 'outstanding') return invoice.lifecycle === 'issued' && invoice.outstanding_minor > 0;
  return filter === 'all' || invoice.status === filter;
}

const FILTERS: ReadonlyArray<{value: Filter; label: string}> = [
  {value: 'all', label: 'All statuses'}, {value: 'overdue', label: 'Overdue'}, {value: 'outstanding', label: 'Outstanding'},
  {value: 'draft', label: 'Not sent'}, {value: 'paid', label: 'Paid'}, {value: 'sent', label: 'Sent'},
  {value: 'partially_paid', label: 'Partly paid'}, {value: 'ready', label: 'Ready'}, {value: 'issued', label: 'Issued'}, {value: 'void', label: 'Void'},
];
const RANGES = [{value: 'all', label: 'All time'}, {value: '30', label: 'Last 30 days'}, {value: '90', label: 'Last 90 days'}] as const;
const SORTS = [{value: 'recent', label: 'Most recent'}, {value: 'amount', label: 'Highest amount'}, {value: 'due', label: 'Due soonest'}] as const;
const BY: Record<InvoiceSort, ((a: DemoInvoice, b: DemoInvoice) => number) | null> = {
  recent: null, amount: (a, b) => b.total_minor - a.total_minor, due: (a, b) => a.due_date.localeCompare(b.due_date),
};

function Choice<T extends string>({label, value, options, onChange}: {label: string; value: T; options: ReadonlyArray<{value: T; label: string}>; onChange: (value: T) => void}) {
  return <label className="period filter-select">
    <span className="visually-hidden">{label}</span>
    <select value={value} onChange={event => { const next = options.find(option => option.value === event.target.value); if (next) onChange(next.value); }}>
      {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select><Icon as={ChevronDown} size={15}/>
  </label>;
}

/** The fictional invoices of the sample workspace, with the choices from the address applied. */
export function SampleInvoices({invoices, asOf, seller, onOpen, address, show, position}: {
  invoices: DemoInvoice[]; asOf: string; seller: string; onOpen: (route: Route) => void;
  address: ListAddress; show: (change: Partial<ListAddress>) => void; position: RefObject<InvoiceListPosition | null>;
}) {
  const [{showOutstanding}] = usePreferences();
  const [query, setQuery] = useState(position.current?.query ?? '');
  const [selectedId, setSelectedId] = useState(position.current?.selectedId ?? '');
  const [sharing, setSharing] = useState<DemoInvoice | null>(null);
  const wide = useMediaQuery(WIDE);
  const toast = useToast();
  const {range, sort} = address;
  // An address may name a choice that only a person's own list has.
  const status = FILTERS.find(({value}) => value === address.status)?.value ?? 'all';

  const asOfDate = asOf.slice(0, 10);
  const visible = useMemo(() => {
    const earliest = range === 'all' ? '' : addDays(asOfDate, 1 - Number(range));
    const term = query.trim().toLocaleLowerCase();
    const rows = invoices.filter(i => (!earliest || (i.issue_date >= earliest && i.issue_date <= asOfDate)) && matches(i, status) &&
      (!term || [i.client_name, i.number, formatMinor(i.currency, i.total_minor), minorToDecimal(i.currency, i.total_minor)].some(text => text.toLocaleLowerCase().includes(term))));
    const by = BY[sort];
    return by ? rows.sort(by) : rows;
  }, [invoices, asOfDate, range, status, sort, query]);
  const options = FILTERS.filter(({value}) => value === 'all' || value === status || invoices.some(invoice => matches(invoice, value)));
  const selected = visible.find(i => i.id === selectedId) ?? visible[0] ?? null;

  function openInvoice(id: string) {
    position.current = {query, selectedId: id};
    onOpen({view: 'invoice', id});
  }
  function clearFilters() {
    setQuery('');
    show({status: undefined, range: 'all'});
  }
  async function copyNumber({number}: DemoInvoice) {
    try { await navigator.clipboard.writeText(number); toast(number + ' copied'); } catch { toast('Copy is unavailable', 'error'); }
  }

  return <>
    <div className="toolbar">
      <div className="search-row"><SearchField label="Search invoices" value={query} onChange={setQuery} placeholder="Search invoices"/></div>
      <div className="invoice-filters">
        <Choice<Filter> label="Invoice status" value={status} options={options} onChange={value => show({status: value === 'all' ? undefined : value})}/>
        <Choice label="Invoice date range" value={range} options={RANGES} onChange={value => show({range: value})}/>
        <Choice label="Order of the invoices" value={sort} options={SORTS} onChange={value => show({sort: value})}/>
      </div>
      <div className="invoice-results">
        <span role="status">{visible.length} {visible.length === 1 ? 'invoice' : 'invoices'}</span>
        {visible.length > 0 && (status !== 'all' || range !== 'all' || query) &&
          <button type="button" className="link-button" onClick={clearFilters}>Clear filters</button>}
      </div>
    </div>
    {visible.length === 0
      ? <EmptyState title="No matching invoices" action={<button type="button" className="button secondary" onClick={clearFilters}>Clear filters</button>}>Try another client name, number or date range.</EmptyState>
      : <div className="split">
        <section className="card list-card" aria-label="Invoices">
          <p className="block-title wide-only-block">{SORTS.find(option => option.value === sort)?.label}</p>
          <ul className="rows">{visible.map(invoice => <InvoiceRow key={invoice.id} invoice={invoice} showOutstanding={showOutstanding}
            selected={wide && selected?.id === invoice.id}
            onOpen={() => wide ? setSelectedId(invoice.id) : openInvoice(invoice.id)}
            trailing={<MenuButton label={'More actions for ' + invoice.number} icon={EllipsisVertical} className="row-actions" items={[
              {label: 'Open', icon: Eye, act: () => openInvoice(invoice.id)},
              {label: 'Share', icon: Share2, act: () => setSharing(invoice)},
              {label: 'Copy number', icon: Copy, act: () => void copyNumber(invoice)},
            ]}/>}/>)}</ul>
        </section>
        {selected && <aside className="card preview-card desk-only-block" aria-label="Invoice preview">
          <p className="block-title">Invoice preview</p>
          <InvoicePaper {...paperFor(selected, seller)}/>
          <div className="preview-meta"><small>Selected invoice</small><strong>{selected.client_name}</strong><span className="muted-note">Due {formatDate(selected.due_date)}</span></div>
          <button type="button" className="button secondary block" onClick={() => openInvoice(selected.id)}>Open invoice</button>
        </aside>}
      </div>}
    {sharing && <ShareDialog open onClose={() => setSharing(null)} fileName={sharing.number} subtitle={sharing.client_name + ' · Fictional sample'}
      subject={'Invoice ' + sharing.number} text={invoiceShareText(sharing, seller)} onOpenDocument={() => openInvoice(sharing.id)}/>}
  </>;
}
