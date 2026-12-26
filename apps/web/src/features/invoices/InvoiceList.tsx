import type {RefObject} from 'react';
import type {User} from '@supabase/supabase-js';
import {Plus} from 'lucide-react';
import {EmptyState, ErrorState, FictionalLabel, Icon, PageHeader} from '../../components/ui/primitives';
import {ListSkeleton} from '../../components/ui/Skeletons';
import type {Draft} from '../../lib/draft';
import {usePreferences} from '../../lib/preferences';
import type {InvoiceFilter, Route} from '../../lib/router';
import {useWorkspaceData} from '../../lib/workspace';
import type {SavedDraft} from '../account/privateWorkspace';
import {DraftInProgress} from './DraftInProgress';
import {useListAddress} from './listAddress';
import {SampleInvoices} from './SampleInvoices';
import {SavedDrafts} from './SavedDrafts';
import './list.css';
import './undoNote.css';

/** What the address leaves out: the words in the search field and the row that was open. Kept while the app is open. */
export interface InvoiceListPosition {query: string; selectedId: string}

/** What works today, stated plainly (no promise of features that are not enabled). */
const INVOICE_TIPS = [
  'Drafts save on this device as you type.',
  'Totals, discounts and tax are calculated on the server.',
  'Numbered invoices and payments arrive once issuance is enabled.',
] as const;

export function InvoiceList({demoActive, user, onNewInvoice, onOpen, onOpenSaved, filter, position}: {
  filter: InvoiceFilter | undefined; position: RefObject<InvoiceListPosition | null>;
  demoActive: boolean; user: User | null; onNewInvoice: () => void; onOpen: (route: Route) => void; onOpenSaved: (draft: SavedDraft, complete: Draft | null) => void;
}) {
  const {state, retry} = useWorkspaceData();
  const [preferences] = usePreferences();
  const {address, show} = useListAddress(filter, preferences.invoiceRange);
  const newButton = <button type="button" className="button primary" onClick={onNewInvoice}><Icon as={Plus} size={18}/>New invoice</button>;
  return <section className="invoices" aria-labelledby="invoices-heading">
    <PageHeader title="Invoices" subtitle={demoActive ? undefined : 'Drafts and documents'} action={newButton} meta={demoActive && state.status === 'ready' ? <FictionalLabel/> : undefined}/>
    <h2 id="invoices-heading" className="visually-hidden">Invoice list</h2>
    <DraftInProgress onOpen={() => onOpen({view: 'invoice-editor'})}/>
    {user ? <SavedDrafts user={user} folder={address.folder} onFolder={folder => show({folder})} position={position} onOpenSaved={onOpenSaved} onNewInvoice={onNewInvoice}/>
      : !demoActive || state.status === 'empty'
      ? <EmptyState art="curious" title="No issued invoices yet" tips={INVOICE_TIPS}>Start a draft with New invoice. Issued invoices will appear here once issuance is enabled for your workspace.</EmptyState>
      : state.status === 'loading' ? <ListSkeleton label="Loading invoices" rows={6} shape="tile"/>
      : state.status === 'error' ? <ErrorState message={state.message} onRetry={retry}/>
      : <SampleInvoices address={address} show={show} position={position} invoices={state.data.invoices} asOf={state.data.as_of} seller={state.data.workspace_name} onOpen={onOpen}/>}
  </section>;
}
