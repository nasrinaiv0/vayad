import type {RefObject} from 'react';
import type {User} from '@supabase/supabase-js';
import {Plus} from 'lucide-react';
import {EmptyState, ErrorState, FictionalLabel, Icon, PageHeader} from '../../components/ui/primitives';
import {Bone, ListSkeleton, LoadingRegion, RowsSkeleton} from '../../components/ui/Skeletons';
import type {Draft} from '../../lib/draft';
import {usePreferences} from '../../lib/preferences';
import type {InvoiceFilter, Route} from '../../lib/router';
import {useWorkspaceData} from '../../lib/workspace';
import type {SavedDraft} from '../account/privateWorkspace';
import {DraftInProgress} from './DraftInProgress';
import {statusOf, useListAddress, viewIn} from './listAddress';
import {OlderList} from './OlderList';
import {PersonalInvoices} from './PersonalInvoices';
import {SampleInvoices} from './SampleInvoices';
import type {KeptInvoices} from './useInvoices';
import './list.css';
import './undoNote.css';

/** What the address leaves out: the words in the search field, the row that was open and what was read. Kept while the app is open. */
export interface InvoiceListPosition {query: string; selectedId: string; kept?: KeptInvoices | undefined}

export function InvoiceList({demoActive, user, filter, position, onNewInvoice, onOpen, onOpenSaved, onOpenOlder, onChanged}: {
  filter: InvoiceFilter | undefined; position: RefObject<InvoiceListPosition | null>;
  demoActive: boolean; user: User | null; onNewInvoice: () => void; onOpen: (route: Route) => void;
  onOpenSaved: (draft: Draft) => void; onOpenOlder: (record: SavedDraft) => void;
  /** A payment, an archive or a deletion changes what the bell and the greeting say. */
  onChanged: () => void;
}) {
  const {state, retry, capabilities} = useWorkspaceData();
  const [preferences] = usePreferences();
  const {address, show} = useListAddress(filter, preferences.invoiceRange);
  const newButton = <button type="button" className="button primary" onClick={onNewInvoice}><Icon as={Plus} size={18}/>New invoice</button>;
  const own = () => {
    if (!user) return null;
    if (!capabilities) return state.status === 'loading' ? <LoadingRegion label="Loading your invoices" className="card list-card invoice-list">
        <span className="invoice-tools"><Bone h={52} r={16}/><Bone h={44} r={16}/></span><RowsSkeleton rows={5} shape="tile"/></LoadingRegion>
      : <ErrorState message="Your account couldn’t be checked." onRetry={retry}/>;
    // Whole invoices need the complete storage. Without it only what the older records hold can be shown.
    if (capabilities.complete_drafts_configured !== true) return <div className="card list-card"><OlderList owner={user.id} only onOpen={onOpenOlder}/></div>;
    return <PersonalInvoices user={user} view={viewIn(address.status)} onView={view => show({status: statusOf(view)})} position={position}
      canDelete={capabilities.draft_privacy_configured === true} onOpen={onOpen} onOpenSaved={onOpenSaved} onNewInvoice={onNewInvoice} onChanged={onChanged}
      older={<OlderList owner={user.id} onOpen={onOpenOlder}/>}/>;
  };
  return <section className="invoices" aria-labelledby="invoices-heading">
    <PageHeader title="Invoices" action={newButton} meta={demoActive && state.status === 'ready' ? <FictionalLabel/> : undefined}/>
    <h2 id="invoices-heading" className="visually-hidden">Invoice list</h2>
    <DraftInProgress onOpen={() => onOpen({view: 'invoice-editor'})}/>
    {user ? own()
      : !demoActive || state.status === 'empty'
      ? <EmptyState art="curious" title="No invoices yet">Start with New invoice. It is saved on this device as you type.</EmptyState>
      : state.status === 'loading' ? <ListSkeleton label="Loading invoices" rows={6} shape="tile"/>
      : state.status === 'error' ? <ErrorState message={state.message} onRetry={retry}/>
      : <SampleInvoices address={address} show={show} position={position} invoices={state.data.invoices} asOf={state.data.as_of} seller={state.data.workspace_name} onOpen={onOpen}/>}
  </section>;
}
