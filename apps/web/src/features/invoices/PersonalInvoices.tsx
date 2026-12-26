import {useEffect, useRef, useState, type ReactNode, type RefObject} from 'react';
import type {User} from '@supabase/supabase-js';
import {EllipsisVertical, Plus} from 'lucide-react';
import {MenuButton} from '../../components/ui/MenuButton';
import {EmptyState, ErrorState, Icon, SearchField, Segmented} from '../../components/ui/primitives';
import {LoadingRegion, RowsSkeleton} from '../../components/ui/Skeletons';
import type {Draft} from '../../lib/draft';
import {localToday} from '../../lib/format';
import type {Route} from '../../lib/router';
import {UndoNote} from '../automation/UndoNote';
import {useInvoiceActions} from './InvoiceActions';
import type {InvoiceListPosition} from './InvoiceList';
import {InvoiceListRow} from './InvoiceListRow';
import type {InvoiceView, ListedInvoice} from './personalInvoices';
import {useDraftMoves} from './useDraftMoves';
import {useInvoices} from './useInvoices';
import {useOpenSaved} from './useOpenSaved';

const VIEWS: ReadonlyArray<{value: InvoiceView; label: string}> = [
  {value: 'all', label: 'All'}, {value: 'due', label: 'Due'}, {value: 'overdue', label: 'Overdue'}, {value: 'paid', label: 'Paid'}, {value: 'archived', label: 'Archive'},
];
const LISTED: Record<InvoiceView, string> = {all: 'All invoices', due: 'Due invoices', overdue: 'Overdue invoices', paid: 'Paid invoices', archived: 'Archived invoices'};
const MOST_WORDS = 80;
/** What the service can look for: one line of printable text. */
const wordsOf = (query: string) => query.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, MOST_WORDS);

interface Props {
  user: User; view: InvoiceView; onView: (view: InvoiceView) => void; position: RefObject<InvoiceListPosition | null>; canDelete: boolean;
  onOpen: (route: Route) => void; onOpenSaved: (draft: Draft) => void; onNewInvoice: () => void; onChanged: () => void;
  /** Shown under the list once nothing is left to read. */
  older: ReactNode;
}

/** Every invoice of the account in one list, newest first, with what is due, late and paid. */
export function PersonalInvoices({user, view, onView, position, canDelete, onOpen, onOpenSaved, onNewInvoice, onChanged, older}: Props) {
  const [query, setQuery] = useState(position.current?.query ?? '');
  const find = wordsOf(query);
  const list = useInvoices(user.id, {view, find, kept: position.current?.kept});
  const archived = view === 'archived';
  const changed = () => { list.reload(); onChanged(); };
  const {opening, message: failure, open, duplicate} = useOpenSaved(user.id, onOpenSaved);
  const moves = useDraftMoves({owner: user.id, archived, onMoved: changed});
  const area = useRef<HTMLDivElement>(null);
  const [deleted, setDeleted] = useState<ReadonlySet<string>>(new Set());
  const today = localToday();

  // Back from an invoice: the row that was opened is in sight and has the keyboard's place.
  useEffect(() => {
    const id = position.current?.selectedId;
    if (!id) return undefined;
    const frame = requestAnimationFrame(() => requestAnimationFrame(() => {
      const row = area.current?.querySelector<HTMLElement>(`[data-invoice="${CSS.escape(id)}"] .row`);
      row?.scrollIntoView({block: 'center'});
      row?.focus({preventScroll: true});
    }));
    return () => cancelAnimationFrame(frame);
  }, [position]);

  const toList = () => area.current?.focus({preventScroll: true});
  const search = (words: string) => { setQuery(words); position.current = {query: words, selectedId: ''}; };
  function choose(next: InvoiceView) {
    position.current = {query, selectedId: ''};
    onView(next);
  }
  function openRow({id, root_id}: ListedInvoice) {
    position.current = {query, selectedId: root_id, kept: list.keeping()};
    open(id);
  }
  const busy = opening !== '' || moves.moving;
  const actions = useInvoiceActions({owner: user.id, archived, canDelete, onChanged: changed,
    onDuplicate: invoice => { if (!busy) duplicate(invoice.id); },
    // The row goes away with its menu, so the keyboard waits at the top of the list.
    onMove: invoice => { if (!busy) { toList(); moves.move(invoice.id); } },
    onClient: id => { position.current = null; onOpen({view: 'client', id}); },
    onGone: invoice => { setDeleted(ids => new Set(ids).add(invoice.id)); toList(); changed(); }});

  const rows = list.read?.rows.filter(({id}) => !moves.gone.has(id) && !deleted.has(id));
  const empty = rows?.length === 0 && list.exact && !list.read?.next;
  const none = empty && view === 'all' && !find;
  const heard = !rows || list.busy ? '' : rows.length === 1 ? '1 invoice' : list.read?.next ? `The first ${rows.length} invoices` : `${rows.length} invoices`;

  return <div className="card list-card invoice-list">
    <div className="invoice-tools">
      <Segmented<InvoiceView> label="Show" value={view} onChange={choose} options={VIEWS}/>
      {!none && <SearchField label="Search invoices" placeholder="Client or number" value={query} onChange={search}/>}
    </div>
    <p role="status" className="visually-hidden">{opening ? 'Opening the invoice…' : heard}</p>
    <div ref={area} tabIndex={-1} className="invoice-rows" role="group" aria-label={LISTED[view]} aria-busy={list.busy || busy || undefined} data-late={!list.exact || undefined}>
      {!rows && (list.failed ? <ErrorState message="Your invoices couldn’t be loaded." onRetry={list.reload}/>
        : <LoadingRegion label="Loading your invoices"><RowsSkeleton rows={5} shape="tile"/></LoadingRegion>)}
      {rows && list.failed && <p role="alert" className="inline-error">The list couldn’t be read again. <button type="button" className="link-button" onClick={list.reload}>Try again</button></p>}
      {empty && (find ? <EmptyState small live title="No invoices match" action={<button type="button" className="button secondary" onClick={() => search('')}>Clear search</button>}>
        Try another client or number.</EmptyState> : <NoInvoices view={view} onNewInvoice={onNewInvoice}/>)}
      {rows && rows.length > 0 && <ul className="rows">{rows.map(invoice => <li key={invoice.root_id} className="row-item" data-invoice={invoice.root_id} data-opening={opening === invoice.id || undefined}>
        <InvoiceListRow invoice={invoice} today={today} disabled={busy} onOpen={() => openRow(invoice)}/>
        <MenuButton label={invoice.number ? `More for invoice ${invoice.number}` : `More for the invoice of ${invoice.client_name || 'no client'}`} icon={EllipsisVertical} className="row-actions" items={actions.items(invoice)}/>
      </li>)}</ul>}
    </div>
    {list.exact && list.read?.next && <div className="button-row show-more"><button type="button" className="button secondary" disabled={busy || list.busy || list.adding === 'reading'} onClick={() => void list.more()}>
      {list.adding === 'reading' ? 'Loading…' : 'Show more'}</button></div>}
    {list.adding === 'failed' && <p role="alert" className="inline-error">The next invoices couldn’t be loaded. Try again.</p>}
    {(moves.message || failure) && <p role="alert" className="inline-error">{moves.message || failure}</p>}
    {view === 'all' && !find && list.exact && !list.read?.next && older}
    <UndoNote note={moves.note} onUndo={() => { toList(); moves.undo(); }} close={moves.closeNote}/>
    {actions.sheet}
  </div>;
}

function NoInvoices({view, onNewInvoice}: {view: InvoiceView; onNewInvoice: () => void}) {
  switch (view) {
    case 'all': return <EmptyState art="happy" title="No invoices yet" action={<button type="button" className="button primary first-invoice" onClick={onNewInvoice}><Icon as={Plus} size={18}/>New invoice</button>}>
      Write an invoice, look it over and save it. It then waits here on every device you sign in on.</EmptyState>;
    case 'due': return <EmptyState small art="happy" title="Nothing is due">Every invoice you saved is paid.</EmptyState>;
    case 'overdue': return <EmptyState small art="happy" title="Nothing is late">An invoice shows up here the day after its due date.</EmptyState>;
    case 'paid': return <EmptyState small title="No paid invoices yet">Record a payment from an invoice’s menu. Once it is paid in full, it shows up here.</EmptyState>;
    case 'archived': return <EmptyState small title="Nothing in the archive">Archive an invoice from its menu to clear it from your list without deleting it.</EmptyState>;
  }
}
