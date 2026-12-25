import {useEffect, useMemo, useRef, useState, type RefObject} from 'react';
import type {User} from '@supabase/supabase-js';
import {Archive, ArchiveRestore, ArrowDownUp, ChevronDown, Copy, EllipsisVertical, Eye, FileText, Plus, Share2} from 'lucide-react';
import {Glide} from '../../components/ui/Glide';
import {EmptyState, ErrorState, FictionalLabel, Icon, PageHeader, SearchField, Segmented} from '../../components/ui/primitives';
import {addDays, type Draft} from '../../lib/draft';
import {draftFailure, loadListedDraft} from '../../lib/cloudDrafts';
import {displayLocale} from '../../lib/preferences';
import {formatDate, formatDecimal, formatMinor, minorToDecimal} from '../../lib/format';
import {useMediaQuery, WIDE} from '../../lib/media';
import {usePreferences, type InvoiceRange} from '../../lib/preferences';
import {navigate, type InvoiceFilter, type Route} from '../../lib/router';
import {useWorkspaceData, type DemoInvoice} from '../../lib/workspace';
import {setDraftArchived, useSavedDrafts, type DraftFolder, type SavedDraft} from '../account/privateWorkspace';
import {ShareDialog} from '../share/ShareDialog';
import {useToast} from '../../components/ui/Toast';
import {invoiceShareText, paperFor} from './InvoiceDetail';
import {InvoicePaper} from './InvoicePaper';
import {DraftInProgress} from './DraftInProgress';
import {InvoiceRow} from './InvoiceRow';
import {ListSkeleton, RowsSkeleton} from '../../components/ui/Skeletons';

type Filter = 'all' | InvoiceFilter;
export interface InvoiceListPosition {
  range: InvoiceRange;
  query: string;
  sort: 'recent' | 'amount' | 'due';
  selectedId: string;
}
interface ListNavigation {
  filter: Filter | undefined;
  position: RefObject<InvoiceListPosition | null>;
}

function matches(invoice: DemoInvoice, filter: Filter) {
  if (filter === 'issued') return invoice.lifecycle === 'issued';
  if (filter === 'partially_paid') return invoice.lifecycle === 'issued' && invoice.payment_status === 'partially_paid';
  if (filter === 'overdue') return invoice.lifecycle === 'issued' && invoice.overdue;
  if (filter === 'outstanding') return invoice.lifecycle === 'issued' && invoice.outstanding_minor > 0;
  return filter === 'all' || invoice.status === filter;
}

const FILTERS: ReadonlyArray<{value: Filter; label: string}> = [
  {value: 'all', label: 'All statuses'}, {value: 'overdue', label: 'Overdue'}, {value: 'outstanding', label: 'Outstanding'},
  {value: 'draft', label: 'Drafts'}, {value: 'paid', label: 'Paid'}, {value: 'sent', label: 'Sent'},
  {value: 'partially_paid', label: 'Partly paid'}, {value: 'ready', label: 'Ready'}, {value: 'issued', label: 'Issued'}, {value: 'void', label: 'Void'},
];

/** What works today, stated plainly (no promise of features that are not enabled). */
const INVOICE_TIPS = [
  'Drafts save on this device as you type.',
  'Totals, discounts and tax are calculated on the server.',
  'Numbered invoices and payments arrive once issuance is enabled.',
] as const;

export function InvoiceList({demoActive, user, onNewInvoice, onOpen, onOpenSaved, filter, position}: ListNavigation & {
  demoActive: boolean; user: User | null; onNewInvoice: () => void; onOpen: (route: Route) => void; onOpenSaved: (draft: SavedDraft, complete: Draft | null) => void;
}) {
  const {state, retry} = useWorkspaceData();
  const newButton = <button type="button" className="button primary" onClick={onNewInvoice}><Icon as={Plus} size={18}/>New invoice</button>;
  return <section className="invoices" aria-labelledby="invoices-heading">
    <PageHeader title="Invoices" subtitle={demoActive ? undefined : 'Drafts and documents'} action={newButton} meta={demoActive && state.status === 'ready' ? <FictionalLabel/> : undefined}/>
    <h2 id="invoices-heading" className="visually-hidden">Invoice list</h2>
    <DraftInProgress onOpen={() => onOpen({view: 'invoice-editor'})}/>
    {user && <SavedDrafts user={user} onOpenSaved={onOpenSaved}/>}
    {user && !demoActive ? null : !demoActive || state.status === 'empty'
      ? <EmptyState art="curious" title="No issued invoices yet" tips={INVOICE_TIPS}>Start a draft with New invoice. Issued invoices will appear here once issuance is enabled for your workspace.</EmptyState>
      : state.status === 'loading' ? <ListSkeleton label="Loading invoices" rows={6} shape="tile"/>
      : state.status === 'error' ? <ErrorState message={state.message} onRetry={retry}/>
      : <DemoInvoices filter={filter} position={position} invoices={state.data.invoices} asOf={state.data.as_of} seller={state.data.workspace_name} onOpen={onOpen}/>}
  </section>;
}

const savedAt = (row: SavedDraft) => new Date(row.created_at).toLocaleString(displayLocale(), {dateStyle: 'medium', timeStyle: 'short'});
/** A draft saved before Vayad kept whole documents has no client to name. */
function draftTitle(row: SavedDraft): string {
  if (row.summary) return row.summary.client || 'No client yet';
  return `${row.currency} draft · ${row.items.length} ${row.items.length === 1 ? 'item' : 'items'}`;
}
function draftDetail(row: SavedDraft): string {
  const note = row.earlier ? 'Earlier revision · Opens as a copy' : row.complete ? '' : 'Items only';
  return [row.summary?.number, savedAt(row), note].filter(Boolean).join(' · ');
}

interface SavedProps {user: User; onOpenSaved: (draft: SavedDraft, complete: Draft | null) => void}

function SavedDrafts(props: SavedProps) {
  const [folder, setFolder] = useState<DraftFolder>('active');
  const [moving, setMoving] = useState(false);
  return <section className="card list-card draft-folders" aria-labelledby="saved-title">
    <h2 id="saved-title" className="block-title">Drafts</h2>
    <Segmented<DraftFolder> label="Saved draft folder" disabled={moving} value={folder} onChange={setFolder}
      options={[{value:'active',label:'Active'},{value:'archived',label:'Archived'}]}/>
    <SavedDraftRows key={folder} folder={folder} moving={moving} setMoving={setMoving} {...props}/>
  </section>;
}

function SavedDraftRows({user, onOpenSaved, folder, moving, setMoving}: SavedProps & {
  folder: DraftFolder; moving: boolean; setMoving: (value:boolean)=>void;
}) {
  const {capabilities, state, retry} = useWorkspaceData();
  const archived = folder === 'archived';
  const toast = useToast();
  const completeEnabled = capabilities?.complete_drafts_configured === true;
  const [refresh, setRefresh] = useState(0);
  const [pages, setPages] = useState(1);
  const saved = useSavedDrafts(capabilities ? user : null, refresh, completeEnabled, pages, folder);
  const [opening, setOpening] = useState(false);
  const [showEarlier, setShowEarlier] = useState(archived);
  const [message, setMessage] = useState('');
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), [user.id]);
  async function move(row: SavedDraft) {
    if (!capabilities || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setMoving(true);
    setMessage('');
    try {
      await setDraftArchived(user.id, row.id, !archived, controller.signal);
      if (controller.signal.aborted) return;
      toast(archived ? 'Draft restored' : 'Draft archived. Schedules stay unchanged.');
      setRefresh(n => n + 1);
    } catch {
      if (!controller.signal.aborted) {
        // A write may have committed before its response was lost. Re-read the
        // source folder rather than asking the customer to repeat the write.
        setMessage('We couldn’t confirm the move. Check the refreshed folders.');
        setRefresh(n => n + 1);
      }
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setMoving(false);
    }
  }
  async function open(row: SavedDraft) {
    if (!capabilities || request.current) return;
    if (!completeEnabled) { onOpenSaved(row, null); return; }
    const controller = new AbortController();
    request.current = controller;
    setOpening(true);
    setMessage('');
    try {
      const complete = await loadListedDraft(user.id, row.id, controller.signal);
      if (!controller.signal.aborted) onOpenSaved(row, complete);
    } catch (error) {
      if (!controller.signal.aborted) setMessage(draftFailure(error));
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setOpening(false);
    }
  }
  if (!capabilities) return state.status === 'loading' ? <RowsSkeleton rows={2} shape="tile"/> :
    <ErrorState message="Could not verify private draft storage." onRetry={retry}/>;
  if (saved.status === 'idle') return null;
  const hasEarlier = saved.status === 'ready' && saved.rows.some(row => row.earlier);
  const visible = saved.status === 'ready' ? saved.rows.filter(row => showEarlier || !row.earlier) : [];
  return <div aria-busy={saved.status === 'loading' || moving}>
    {saved.status === 'loading' && <RowsSkeleton rows={2} shape="tile"/>}
    {saved.status === 'error' && <ErrorState message="Your saved drafts could not be loaded." onRetry={() => setRefresh(n => n + 1)}/>}
    {!archived && hasEarlier && <button type="button" className="button secondary small" disabled={opening || moving}
      aria-pressed={showEarlier} onClick={() => setShowEarlier(value => !value)}>
      {showEarlier ? 'Hide earlier revisions' : 'Show earlier revisions'}
    </button>}
    {saved.status === 'ready' && (visible.length === 0 ? <EmptyState small art={archived ? 'curious' : 'happy'} title={saved.hasMore || hasEarlier ? 'No current drafts on this page' : archived ? 'No archived drafts' : 'No saved drafts yet'}>
        {archived || saved.hasMore || hasEarlier ? undefined : 'Drafts you save from the invoice review appear here.'}</EmptyState> :
      <ul className="rows">{visible.map(row => <li key={row.id} className="row-item"><button type="button" className="row" disabled={opening || moving} onClick={() => void open(row)}>
        <span className="row-icon"><Icon as={FileText} size={18}/></span>
        <span className="row-main"><strong dir="auto">{draftTitle(row)}</strong><small>{draftDetail(row)}</small></span>
        {row.summary && <span className="row-end"><strong className="amount">{formatDecimal(row.currency, row.summary.total)}</strong></span>}
      </button>
        <button type="button" className="icon-button" title={archived ? 'Restore draft' : 'Archive draft'}
          aria-label={`${archived ? 'Restore' : 'Archive'} draft ${row.summary?.client ? 'for ' + row.summary.client : 'in ' + row.currency} from ${savedAt(row)}`}
          disabled={opening || moving} onClick={()=>void move(row)}>
          <Icon as={archived ? ArchiveRestore : Archive} size={19}/>
        </button>
      </li>)}</ul>)}
    {saved.status === 'ready' && saved.hasMore && <div className="button-row">
      <button type="button" className="button secondary" disabled={opening || moving} onClick={() => setPages(n => n + 1)}>Load older drafts</button>
    </div>}
    {opening && <p role="status" className="field-hint">Opening saved draft…</p>}
    {message && <p role="alert" className="inline-error">{message}</p>}
  </div>;
}

function DemoInvoices({invoices, asOf, seller, onOpen, filter = 'all', position}: ListNavigation & {invoices: DemoInvoice[]; asOf: string; seller: string; onOpen: (route: Route) => void}) {
  const [preferences] = usePreferences();
  const [range, setRange] = useState(position.current?.range ?? (filter === 'all' ? preferences.invoiceRange : 'all'));
  const [query, setQuery] = useState(position.current?.query ?? '');
  const [sort, setSort] = useState<InvoiceListPosition['sort']>(position.current?.sort ?? 'recent');
  const [sortOpen, setSortOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(position.current?.selectedId ?? null);
  function openInvoice(id: string) {
    position.current = {range, query, sort, selectedId: id};
    onOpen({view: 'invoice', id});
  }
  function setFilter(value: Filter) {
    navigate({view: 'invoices', filter: value === 'all' ? undefined : value}, {replace: true});
  }
  const [menu, setMenu] = useState<string | null>(null);
  const [sharing, setSharing] = useState<DemoInvoice | null>(null);
  const [notice, setNotice] = useState('');
  const wide = useMediaQuery(WIDE);
  const toast = useToast();
  const asOfDate = asOf.slice(0, 10);
  const earliest = range === 'all' ? null : addDays(asOfDate, 1 - Number(range));
  const inRange = useMemo(() => earliest ? invoices.filter(i => i.issue_date >= earliest && i.issue_date <= asOfDate) : invoices,
    [invoices, earliest, asOfDate]);
  const options = FILTERS.filter(option => option.value === 'all' || option.value === filter ||
    invoices.some(invoice => matches(invoice, option.value)));
  const term = query.trim().toLocaleLowerCase();
  const visible = inRange.filter(i => matches(i, filter) &&
    (!term || [i.client_name, i.number, formatMinor(i.currency, i.total_minor), minorToDecimal(i.currency, i.total_minor)].some(v => v.toLocaleLowerCase().includes(term))));
  if (sort === 'amount') visible.sort((a, b) => b.total_minor - a.total_minor);
  if (sort === 'due') visible.sort((a, b) => a.due_date.localeCompare(b.due_date));
  const selected = visible.find(i => i.id === selectedId) ?? visible[0] ?? null;

  function clearFilters() {
    setQuery('');
    setFilter('all');
    setRange('all');
  }

  async function copyNumber(invoice: DemoInvoice) {
    setMenu(null);
    try { await navigator.clipboard.writeText(invoice.number); setNotice(invoice.number + ' copied'); toast(invoice.number + ' copied'); } catch { setNotice('Copy is unavailable'); toast('Copy is unavailable', 'error'); }
  }

  return <>
    <div className="toolbar">
      <div className="search-row">
        <SearchField label="Search invoices" value={query} onChange={setQuery} placeholder="Find invoices"/>
        <div className="row-menu">
          <button type="button" className="square-button" aria-label="Sort invoices" aria-haspopup="menu" aria-expanded={sortOpen} onClick={() => setSortOpen(o => !o)}><Icon as={ArrowDownUp} size={19}/></button>
          {sortOpen && <div className="menu" role="menu" aria-label="Sort by" onKeyDown={e => { if (e.key === 'Escape') setSortOpen(false); }}>
            {([['recent', 'Most recent'], ['amount', 'Highest amount'], ['due', 'Due soonest']] as const).map(([value, label]) =>
              <button type="button" role="menuitemradio" aria-checked={sort === value} key={value} onClick={() => { setSort(value); setSortOpen(false); }}>{label}</button>)}
            <Glide to="pointed"/>
          </div>}
        </div>
      </div>
      <div className="invoice-filters">
        <label className="period filter-select">
          <span className="visually-hidden">Invoice status</span>
          <select value={filter} onChange={event => setFilter(event.target.value as Filter)}>
            {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select><Icon as={ChevronDown} size={15}/>
        </label>
        <label className="period filter-select">
          <span className="visually-hidden">Invoice date range</span>
          <select value={range} onChange={event => setRange(event.target.value as InvoiceRange)}>
            <option value="all">All time</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option>
          </select><Icon as={ChevronDown} size={15}/>
        </label>
      </div>
      <div className="invoice-results">
        <span role="status">{visible.length} {visible.length === 1 ? 'invoice' : 'invoices'}{notice && <span className="visually-hidden">. {notice}</span>}</span>
        {visible.length > 0 && (filter !== 'all' || range !== 'all' || query) &&
          <button type="button" className="link-button" onClick={clearFilters}>Clear filters</button>}
      </div>
    </div>
    {visible.length === 0
      ? <EmptyState title="No matching invoices" action={<button type="button" className="button secondary" onClick={clearFilters}>Clear filters</button>}>Try another client name, number or date range.</EmptyState>
      : <div className="split">
        <section className="card list-card" aria-label="Invoices">
          <p className="block-title wide-only-block">{sort === 'due' ? 'Due soonest' : sort === 'amount' ? 'Highest amount' : 'Most recent'}</p>
          <ul className="rows">{visible.map(invoice => <InvoiceRow key={invoice.id} invoice={invoice} showOutstanding={preferences.showOutstanding}
            selected={wide && selected?.id === invoice.id}
            onOpen={() => wide ? setSelectedId(invoice.id) : openInvoice(invoice.id)}
            trailing={<div className="row-menu">
              <button type="button" className="icon-button" aria-label={'More actions for ' + invoice.number} aria-expanded={menu === invoice.id} onClick={() => setMenu(m => m === invoice.id ? null : invoice.id)}><Icon as={EllipsisVertical} size={18}/></button>
              {menu === invoice.id && <div className="menu" role="menu" onKeyDown={e => { if (e.key === 'Escape') setMenu(null); }}>
                <button type="button" role="menuitem" onClick={() => { setMenu(null); openInvoice(invoice.id); }}><Icon as={Eye} size={16}/>Open</button>
                <button type="button" role="menuitem" onClick={() => { setMenu(null); setSharing(invoice); }}><Icon as={Share2} size={16}/>Share</button>
                <button type="button" role="menuitem" onClick={() => void copyNumber(invoice)}><Icon as={Copy} size={16}/>Copy number</button>
                <Glide to="pointed"/>
              </div>}
            </div>}/>)}</ul>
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
