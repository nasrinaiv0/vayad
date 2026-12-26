import {useSubscription} from '../../lib/entitlement';
import {lazy, Suspense, useEffect, useState} from 'react';
import type {User} from '@supabase/supabase-js';
import {ChevronRight, Clock, History, Layers, Plus, Users} from 'lucide-react';
import {Dialog} from '../../components/ui/Dialog';
import {Avatar, EmptyState, ErrorState, FictionalLabel, Icon, Kpi, PageHeader, SearchField} from '../../components/ui/primitives';
import {useToast} from '../../components/ui/Toast';
import {formatDate, formatMinor} from '../../lib/format';
import {useMediaQuery, WIDE} from '../../lib/media';
import {usePreferences} from '../../lib/preferences';
import type {Route} from '../../lib/router';
import {useWorkspaceData, type DemoClient} from '../../lib/workspace';
import {workspace} from '../../utils/supabase/client';
import {ClientSummary} from './ClientDetail';
import {Address} from '../../components/ui/Address';
import {ContactDialog} from './ContactDialog';
import {cardOf, isContact, localContacts, newCard, type ClientCard} from './contacts';
import {shownPhone} from './reach';
import './profile/clientPage.css';
import {KpisSkeleton, ListSkeleton, LoadingRegion, RowsSkeleton} from '../../components/ui/Skeletons';

const BusinessActivity = lazy(() => import('../automation/WorkspaceControls').then(m => ({default: m.BusinessActivity})));

const CLIENT_TIPS = [
  'Add a client once and reuse them on every invoice.',
  'See what each client has paid and still owes.',
  'Your client list is private to your account.',
] as const;

export function Clients({demoActive, user, onSignIn, onOpen, onInvoiceClient}: {demoActive: boolean; onInvoiceClient: (name: string) => void; user: User | null; onSignIn: () => void; onOpen: (route: Route) => void}) {
  const {state, retry} = useWorkspaceData();
  if (user && workspace && !demoActive) return <PrivateDirectory key={user.id} owner={user.id} onOpen={onOpen}/>;
  const signIn = workspace && !user ? <button type="button" className="button secondary small" onClick={onSignIn}>Sign in to view clients</button> : null;
  const showsSample = demoActive && state.status !== 'empty';
  return <section className="clients" aria-labelledby="clients-heading">
    <PageHeader title="Clients" subtitle={showsSample ? undefined : 'Your customers and business contacts'} meta={demoActive && state.status === 'ready' ? <FictionalLabel/> : undefined}
      action={showsSample ? signIn : undefined}/>
    <h2 id="clients-heading" className="visually-hidden">Client list</h2>
    {!showsSample ? (workspace
      ? <EmptyState art="happy" title="All your clients in one place" tips={CLIENT_TIPS}
          action={<button type="button" className="button primary" onClick={onSignIn}>Sign in to view clients</button>}>
          Sign in to keep client details, history and balances private and synced across your devices.</EmptyState>
      : <EmptyState title="Client storage isn't connected">Client storage requires a connected workspace.</EmptyState>)
      : state.status === 'loading' ? <><KpisSkeleton/><ListSkeleton label="Loading clients" rows={6}/></>
      : state.status === 'error' ? <ErrorState message={state.message} onRetry={retry}/>
      : <DemoClients clients={state.data.clients} currency={state.data.totals[0]?.currency ?? 'PHP'} activeCount={state.data.active_clients} onOpen={onOpen} onInvoiceClient={onInvoiceClient}/>}
  </section>;
}

function DemoClients({clients, currency, activeCount, onOpen, onInvoiceClient}: {onInvoiceClient: (name: string) => void; clients: DemoClient[]; currency: string; activeCount: number; onOpen: (route: Route) => void}) {
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [prefs] = usePreferences();
  const wide = useMediaQuery(WIDE);
  const term = query.trim().toLocaleLowerCase();
  const visible = clients.filter(c => !term || (c.name + ' ' + c.email).toLocaleLowerCase().includes(term));
  const selected = visible.find(c => c.id === selectedId) ?? visible[0] ?? null;
  const collected = clients.reduce((sum, c) => sum + c.collected_minor, 0);
  const outstanding = clients.reduce((sum, c) => sum + c.outstanding_minor, 0);
  return <>
    <div className="toolbar"><SearchField label="Search clients" value={query} onChange={setQuery} placeholder="Search clients"/></div>
    <div className="kpis kpis-3">
      <Kpi icon={Users} label="Total clients" value={activeCount.toString()}/>
      <Kpi icon={Layers} label="Collected" value={formatMinor(currency, collected)} tone="positive"/>
      <Kpi icon={Clock} label="Outstanding" value={formatMinor(currency, outstanding)} tone="warning"/>
    </div>
    {visible.length === 0 ? <EmptyState title="No matching clients" action={<button type="button" className="button secondary" onClick={() => setQuery('')}>Clear search</button>}>Try a different name or email.</EmptyState> :
      <div className="split">
        <section className="card list-card" aria-labelledby="all-clients">
          <h2 id="all-clients" className="block-title">All clients</h2>
          <ul className="rows">{visible.map(client => <li key={client.id} className={'row-item' + (wide && selected?.id === client.id ? ' selected' : '')}>
            <button type="button" className="row" aria-current={wide && selected?.id === client.id ? 'true' : undefined}
              onClick={() => wide ? setSelectedId(client.id) : onOpen({view: 'client', id: client.id})}>
              <Avatar name={client.name}/>
              <span className="row-main"><strong>{client.name}</strong><small>{client.invoice_count} {client.invoice_count === 1 ? 'invoice' : 'invoices'} · Last: {formatDate(client.last_invoice_date, 'short')}</small></span>
              <span className="row-end money-pair">
                <strong className="amount tone-positive">{formatMinor(currency, client.collected_minor, {cents: true})}</strong><small>Collected</small>
                {prefs.showOutstanding && <><strong className={'amount' + (client.outstanding_minor ? ' tone-warning' : '')}>{formatMinor(currency, client.outstanding_minor, {cents: true})}</strong><small>Outstanding</small></>}
              </span>
            </button>
          </li>)}</ul>
        </section>
        {selected && wide && <aside className="card side-panel" aria-label={selected.name + ' summary'}>
          <ClientSummary client={selected} currency={currency} compact onInvoiceClient={onInvoiceClient} onOpen={onOpen}/>
        </aside>}
      </div>}
  </>;
}

/* ---- Private directory (signed-in, owner-only via RLS) ----------------------------------------- */

const PAGE = 25;

/** Where the person was in the list, so coming back from a client returns there. Gone when the page is closed. */
let left = {owner: '', search: '', page: 0};

function PrivateDirectory({owner, onOpen}: {owner: string; onOpen: (route: Route) => void}) {
  const paid=useSubscription();
  const {capabilities} = useWorkspaceData();
  // Business workspaces are switched off for customers. A way in stands here only where the service has them.
  const business = paid && capabilities?.group_collection_sandbox_configured === true;
  const toast = useToast();
  const [activity, setActivity] = useState(false);
  const [contacts, setContacts] = useState<ClientCard[]>([]);
  const [search, setSearch] = useState(() => left.owner === owner ? left.search : '');
  const [page, setPage] = useState(() => left.owner === owner ? left.page : 0);
  useEffect(() => { left = {owner, search, page}; }, [owner, search, page]);
  const [more, setMore] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [editing, setEditing] = useState<ClientCard | null>(null);

  useEffect(() => {
    if (paid && !workspace) return undefined;
    const controller = new AbortController();
    setState('loading');
    const timer = window.setTimeout(async () => {
      try {
        const first = page * PAGE;
        if (!paid) {
          const items=localContacts(owner)
            .filter(c=>c.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()))
            .sort((a,b)=>a.name.localeCompare(b.name));
          setContacts(items.slice(first,first+PAGE).map(cardOf));
          setMore(items.length>first+PAGE);
          setState('ready');
          return;
        }
        let query = workspace!.from('workspace_clients').select('id,name,email,phone').is('workspace_id', null);
        if (search.trim()) query = query.ilike('name', '%' + search.trim().replace(/[\\_%]/g, c => '\\' + c) + '%');
        const {data, error} = await query.order('name').order('id').range(first, first + PAGE).abortSignal(controller.signal);
        if (controller.signal.aborted) return;
        if (error || !Array.isArray(data) || !data.every(isContact)) throw new Error('invalid');
        setContacts(data.slice(0, PAGE).map(cardOf));
        setMore(data.length > PAGE);
        setState('ready');
      } catch {
        if (!controller.signal.aborted) setState('error');
      }
    }, search ? 180 : 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [search, page, refresh, owner, paid]);

  return <section className="clients client-directory" aria-labelledby="private-clients">
    <PageHeader title="Clients" subtitle={paid?'Your private client directory':'On this device until you log out'}
      action={<button type="button" className="button primary" onClick={() => setEditing(newCard())}><Icon as={Plus} size={18}/>Add client</button>}/>
    <h2 id="private-clients" className="visually-hidden">Private clients</h2>
    <div className="toolbar">
      <SearchField label="Find a client" value={search} onChange={value => { setSearch(value); setPage(0); }} placeholder="Search clients"/>
    </div>
    {activity && <Dialog open title="Business collection history" onClose={() => setActivity(false)}>
      <Suspense fallback={<p role="status">Opening history…</p>}><BusinessActivity owner={owner}/></Suspense>
    </Dialog>}
    <section className="card list-card" aria-label="Client directory" aria-busy={state === 'loading'}>
      {state === 'loading' ? <LoadingRegion label="Loading clients…"><RowsSkeleton rows={4} end={false}/></LoadingRegion>
        : state === 'error' ? <ErrorState message="Your client directory could not be loaded." onRetry={() => setRefresh(n => n + 1)}/>
        : contacts.length === 0 ? <EmptyState art={search ? 'curious' : 'happy'} title={search ? 'No clients match your search' : 'No clients yet'}
            action={search ? <button className="button secondary" type="button" onClick={() => { setSearch(''); setPage(0); }}>Clear search</button> : undefined}>
            {search ? 'Try a different name.' : 'Add a client to keep their details, history and invoice design together.'}</EmptyState>
        : <ul className="rows">{contacts.map(contact => <li key={contact.id} className="row-item">
          <button type="button" className="row private-client" onClick={() => onOpen({view: 'client', id: contact.id})}>
            <Avatar name={contact.name}/>
            <span className="row-main"><strong dir="auto">{contact.name}</strong><small>{contact.email ? <Address email={contact.email}/> : shownPhone(contact.phone) || 'No email or phone yet'}</small></span>
            <Icon as={ChevronRight} size={18}/>
          </button>
        </li>)}</ul>}
      {(page > 0 || more) && <div className="pager">
        <button type="button" className="button secondary" disabled={!page} onClick={() => setPage(n => n - 1)}>Previous</button>
        <span>Page {page + 1}</span>
        <button type="button" className="button secondary" disabled={!more} onClick={() => setPage(n => n + 1)}>Next</button>
      </div>}
    </section>
    {business && <button className="link-button client-history" type="button" aria-haspopup="dialog" onClick={() => setActivity(true)}><Icon as={History} size={16}/>Business collection history</button>}
    {editing && <ContactDialog owner={owner} paid={paid} contact={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); toast('Client added', 'success'); onOpen({view: 'client', id: editing.id}); }}/>}
  </section>;
}
