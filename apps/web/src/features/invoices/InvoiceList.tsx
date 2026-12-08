import {useEffect, useMemo, useRef, useState} from 'react';
import type {User} from '@supabase/supabase-js';
import {ArrowDownUp, Copy, EllipsisVertical, Eye, FilePen, FileText, Plus, Share2} from 'lucide-react';
import {Chips, EmptyState, ErrorState, FictionalLabel, Icon, PageHeader, SearchField} from '../../components/ui/primitives';
import {addDays, useDraft, type Draft} from '../../lib/draft';
import {formatDate, formatMinor, minorToDecimal} from '../../lib/format';
import {useMediaQuery, WIDE} from '../../lib/media';
import {usePreferences, type InvoiceRange} from '../../lib/preferences';
import type {Route} from '../../lib/router';
import {useWorkspaceData, type DemoInvoice, type InvoiceStatus} from '../../lib/workspace';
import {privateStorageConfigured, useSavedDrafts, type SavedDraft} from '../account/privateWorkspace';
import {failureFor, openComplete, openLegacy, readStoredDraft, type CloudFailure} from '../drafts/cloudDraft';
import {ShareDialog} from '../share/ShareDialog';
import {useToast} from '../../components/ui/Toast';
import {invoiceShareText, paperFor} from './InvoiceDetail';
import {InvoicePaper} from './InvoicePaper';
import {InvoiceRow} from './InvoiceRow';
import {ListSkeleton, RowsSkeleton} from '../../components/ui/Skeletons';

type Filter = 'all' | InvoiceStatus;
const FILTERS: ReadonlyArray<{value: Filter; label: string}> = [
  {value: 'all', label: 'All'}, {value: 'draft', label: 'Drafts'}, {value: 'ready', label: 'Ready'}, {value: 'sent', label: 'Sent'},
  {value: 'partially_paid', label: 'Partial'}, {value: 'overdue', label: 'Overdue'}, {value: 'paid', label: 'Paid'},
];

/** What works today, stated plainly (no promise of features that are not enabled). */
const INVOICE_TIPS = [
  'Drafts save on this device as you type.',
  'Totals, discounts and tax are calculated on the server.',
  'Numbered invoices and payments arrive once issuance is enabled.',
] as const;

export function InvoiceList({demoActive, user, onNewInvoice, onOpen, onOpenSaved}: {
  demoActive: boolean; user: User | null; onNewInvoice: () => void; onOpen: (route: Route) => void; onOpenSaved: (draft: Draft) => void;
}) {
  const {state, retry} = useWorkspaceData();
  const newButton = <button type="button" className="button primary" onClick={onNewInvoice}><Icon as={Plus} size={18}/>New invoice</button>;
  return <section className="invoices" aria-labelledby="invoices-heading">
    <PageHeader title="Invoices" subtitle="All invoices and documents" action={newButton} meta={demoActive && state.status === 'ready' ? <FictionalLabel/> : undefined}/>
    <h2 id="invoices-heading" className="visually-hidden">Invoice list</h2>
    <DraftInProgress onOpen={() => onOpen({view: 'invoice-editor'})}/>
    {user && <SavedDrafts user={user} onOpenSaved={onOpenSaved}/>}
    {!demoActive || state.status === 'empty'
      ? <EmptyState art="curious" title="No issued invoices yet" tips={INVOICE_TIPS}>Start a draft with New invoice. Issued invoices will appear here once issuance is enabled for your workspace.</EmptyState>
      : state.status === 'loading' ? <ListSkeleton label="Loading invoices" rows={6} shape="tile"/>
      : state.status === 'error' ? <ErrorState message={state.message} onRetry={retry}/>
      : <DemoInvoices invoices={state.data.invoices} asOf={state.data.as_of} seller={state.data.workspace_name} onOpen={onOpen}/>}
  </section>;
}

function DraftInProgress({onOpen}: {onOpen: () => void}) {
  const {draft, dirty} = useDraft();
  if (!dirty) return null;
  return <button type="button" className="card resume" onClick={onOpen}>
    <span className="row-icon accent"><Icon as={FilePen} size={18}/></span>
    <span className="row-main"><strong>Continue your draft</strong><small>{draft.clientName || 'No client yet'} · {draft.lines.length} {draft.lines.length === 1 ? 'item' : 'items'} · {draft.currency}</small></span>
    <span className="chevron" aria-hidden="true"/>
  </button>;
}

const OPEN_FAILURE: Partial<Record<CloudFailure, string>> = {
  session: 'Sign in again to open this draft.',
  assurance: 'Confirm your sign-in, including two-factor authentication, to open this draft.',
  missing: 'This draft is not in your account.',
  offline: 'You’re offline. Connect to open this draft.',
};

function SavedDrafts({user, onOpenSaved}: {user: User; onOpenSaved: (draft: Draft) => void}) {
  const saved = useSavedDrafts(user);
  const {capabilities} = useWorkspaceData();
  const [preferences] = usePreferences();
  const [opening, setOpening] = useState<string | null>(null);
  const [failure, setFailure] = useState('');
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const complete = privateStorageConfigured && capabilities?.complete_drafts_configured === true;

  async function open(row: SavedDraft) {
    if (!complete) { onOpenSaved(openLegacy(row, preferences.paymentTermsDays)); return; }
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setOpening(row.id);
    setFailure('');
    try {
      const stored = await readStoredDraft(user.id, row.id, controller.signal);
      if (controller.signal.aborted) return;
      onOpenSaved(stored.status === 'complete' ? openComplete(row.id, stored) : openLegacy(row, preferences.paymentTermsDays));
    } catch (error) {
      if (!controller.signal.aborted) setFailure(OPEN_FAILURE[failureFor(error)] ?? 'This draft could not be opened. Try again.');
    } finally {
      if (!controller.signal.aborted) setOpening(null);
    }
  }

  if (saved.status === 'idle') return null;
  return <section className="card list-card" aria-labelledby="saved-title" aria-busy={saved.status === 'loading' || opening !== null}>
    <h2 id="saved-title" className="block-title">Saved private drafts</h2>
    {saved.status === 'loading' && <RowsSkeleton rows={2} shape="tile"/>}
    {saved.status === 'error' && <p role="alert">Your saved drafts could not be loaded.</p>}
    {failure && <p role="alert" className="inline-error saved-failure">{failure}</p>}
    {saved.status === 'ready' && (saved.rows.length === 0 ? <p className="muted-note">No saved drafts yet.</p> :
      <ul className="rows">{saved.rows.slice(0, 10).map(row => <li key={row.id} className="row-item"><button type="button" className="row" disabled={opening !== null} onClick={() => void open(row)}>
        <span className="row-icon"><Icon as={FileText} size={18}/></span>
        <span className="row-main"><strong>{row.currency} draft · {row.items.length} {row.items.length === 1 ? 'item' : 'items'}</strong><small>{new Date(row.created_at).toLocaleString()}</small></span>
        {opening === row.id && <span className="row-end"><span className="muted-note" role="status">Opening…</span></span>}
      </button></li>)}</ul>)}
  </section>;
}

function DemoInvoices({invoices, asOf, seller, onOpen}: {invoices: DemoInvoice[]; asOf: string; seller: string; onOpen: (route: Route) => void}) {
  const [preferences] = usePreferences();
  const [range, setRange] = useState(preferences.invoiceRange);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<'recent' | 'amount' | 'due'>('recent');
  const [sortOpen, setSortOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [sharing, setSharing] = useState<DemoInvoice | null>(null);
  const [notice, setNotice] = useState('');
  const wide = useMediaQuery(WIDE);
  const toast = useToast();
  const asOfDate = asOf.slice(0, 10);
  const earliest = range === 'all' ? null : addDays(asOfDate, 1 - Number(range));
  const inRange = useMemo(() => earliest ? invoices.filter(i => i.issue_date >= earliest && i.issue_date <= asOfDate) : invoices,
    [invoices, earliest, asOfDate]);
  const counts = useMemo(() => {
    const result: Record<string, number> = {all: inRange.length};
    inRange.forEach(i => { result[i.status] = (result[i.status] ?? 0) + 1; });
    return result;
  }, [inRange]);
  const term = query.trim().toLocaleLowerCase();
  const visible = inRange.filter(i => (filter === 'all' || i.status === filter) &&
    (!term || [i.client_name, i.number, formatMinor(i.currency, i.total_minor), minorToDecimal(i.currency, i.total_minor)].some(v => v.toLocaleLowerCase().includes(term))));
  if (sort === 'amount') visible.sort((a, b) => b.total_minor - a.total_minor);
  if (sort === 'due') visible.sort((a, b) => a.due_date.localeCompare(b.due_date));
  const selected = visible.find(i => i.id === selectedId) ?? visible[0] ?? null;
  const options = FILTERS.filter(f => f.value === 'all' || (counts[f.value] ?? 0) > 0).map(f => ({...f, count: counts[f.value] ?? 0}));

  async function copyNumber(invoice: DemoInvoice) {
    setMenu(null);
    try { await navigator.clipboard.writeText(invoice.number); setNotice(invoice.number + ' copied'); toast(invoice.number + ' copied'); } catch { setNotice('Copy is unavailable'); toast('Copy is unavailable', 'error'); }
  }

  return <>
    <div className="toolbar">
      <div className="search-row">
        <SearchField label="Search invoices" value={query} onChange={setQuery} placeholder="Search invoices, clients, or amount…"/>
        <div className="row-menu">
          <button type="button" className="square-button" aria-label="Sort invoices" aria-haspopup="menu" aria-expanded={sortOpen} onClick={() => setSortOpen(o => !o)}><Icon as={ArrowDownUp} size={19}/></button>
          {sortOpen && <div className="menu" role="menu" aria-label="Sort by" onKeyDown={e => { if (e.key === 'Escape') setSortOpen(false); }}>
            {([['recent', 'Most recent'], ['amount', 'Highest amount'], ['due', 'Due soonest']] as const).map(([value, label]) =>
              <button type="button" role="menuitemradio" aria-checked={sort === value} key={value} onClick={() => { setSort(value); setSortOpen(false); }}>{label}</button>)}
          </div>}
        </div>
      </div>
      <label className="period invoice-date-filter"><span className="visually-hidden">Invoice date range</span>
        <select value={range} onChange={event => { setRange(event.target.value as InvoiceRange); setFilter('all'); }}>
          <option value="all">All time</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option>
        </select></label>
      <Chips label="Filter invoices" options={options} value={filter} onChange={setFilter}/>
    </div>
    <p className="visually-hidden" role="status">{visible.length} {visible.length === 1 ? 'invoice' : 'invoices'}{notice ? '. ' + notice : ''}</p>
    {visible.length === 0
      ? <EmptyState title="No matching invoices" action={<button type="button" className="button secondary" onClick={() => { setQuery(''); setFilter('all'); setRange('all'); }}>Clear filters</button>}>Try another client name, number or date range.</EmptyState>
      : <div className="split">
        <section className="card list-card" aria-label="Invoices">
          <p className="block-title wide-only-block">Recent invoices</p>
          <ul className="rows">{visible.map(invoice => <InvoiceRow key={invoice.id} invoice={invoice} showOutstanding={preferences.showOutstanding}
            selected={wide && selected?.id === invoice.id}
            onOpen={() => wide ? setSelectedId(invoice.id) : onOpen({view: 'invoice', id: invoice.id})}
            trailing={<div className="row-menu">
              <button type="button" className="icon-button" aria-label={'More actions for ' + invoice.number} aria-expanded={menu === invoice.id} onClick={() => setMenu(m => m === invoice.id ? null : invoice.id)}><Icon as={EllipsisVertical} size={18}/></button>
              {menu === invoice.id && <div className="menu" role="menu" onKeyDown={e => { if (e.key === 'Escape') setMenu(null); }}>
                <button type="button" role="menuitem" onClick={() => { setMenu(null); onOpen({view: 'invoice', id: invoice.id}); }}><Icon as={Eye} size={16}/>Open</button>
                <button type="button" role="menuitem" onClick={() => { setMenu(null); setSharing(invoice); }}><Icon as={Share2} size={16}/>Share</button>
                <button type="button" role="menuitem" onClick={() => void copyNumber(invoice)}><Icon as={Copy} size={16}/>Copy number</button>
              </div>}
            </div>}/>)}</ul>
        </section>
        {selected && <aside className="card preview-card desk-only-block" aria-label="Invoice preview">
          <p className="block-title">Invoice preview</p>
          <InvoicePaper {...paperFor(selected, seller)}/>
          <div className="preview-meta"><small>Selected invoice</small><strong>{selected.client_name}</strong><span className="muted-note">Due {formatDate(selected.due_date)}</span></div>
          <button type="button" className="button secondary block" onClick={() => onOpen({view: 'invoice', id: selected.id})}>Open invoice</button>
        </aside>}
      </div>}
    {sharing && <ShareDialog open onClose={() => setSharing(null)} fileName={sharing.number} subtitle={sharing.client_name + ' · Fictional sample'}
      subject={'Invoice ' + sharing.number} text={invoiceShareText(sharing, seller)}/>}
  </>;
}
