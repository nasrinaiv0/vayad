import {useState} from 'react';
import {Plus, Settings2} from 'lucide-react';
import {Avatar, EmptyState, ErrorState, Icon} from '../../../components/ui/primitives';
import {DetailSkeleton} from '../../../components/ui/Skeletons';
import {useToast} from '../../../components/ui/Toast';
import {useSubscription} from '../../../lib/entitlement';
import {useLargeTitle} from '../../../lib/pageTitle';
import type {Route} from '../../../lib/router';
import {BarAction} from '../../../components/ui/PageBar';
import {useWorkspaceData} from '../../../lib/workspace';
import {usePlans} from '../../send/usePlans';
import {Address} from '../../../components/ui/Address';
import {ContactDialog} from '../ContactDialog';
import {shownPhone} from '../reach';
import {ClientDesignRow} from './ClientDesignRow';
import {ClientMoney} from './ClientMoney';
import {ClientRecords} from './ClientRecords';
import {ClientReminders} from './ClientReminders';
import {ClientWays} from './ClientWays';
import type {ClientDesign} from './clientProfile';
import {useClient} from './useClient';
import './clientPage.css';

export type InvoicedClient = {name: string; email?: string; design?: ClientDesign | null};

/** One client: who they are, what they paid and owe, their history, and the design their invoices start with. */
export function ClientPage({owner, id, onOpen, onInvoiceClient}: {
  owner: string; id: string; onOpen: (route: Route) => void; onInvoiceClient: (client: InvoicedClient) => void;
}) {
  const paid = useSubscription();
  const {capabilities} = useWorkspaceData();
  const {state, reload, show} = useClient(owner, id, !paid ? 'device' : capabilities?.complete_drafts_configured ? 'profile' : 'contact');
  const {reload: checkPlans} = usePlans(paid && capabilities?.complete_drafts_configured ? owner : null);
  /** A payment or a new setting can stop a plan or start it again. */
  const refreshPlans = () => void checkPlans().catch(() => { /* the reminders card says so */ });
  const [settings, setSettings] = useState(false);
  const toast = useToast();
  const heading = useLargeTitle(state.status === 'ready' ? state.contact.name : '');
  const back = () => onOpen({view: 'clients'});
  if (state.status === 'loading') return <DetailSkeleton label="Loading client"/>;
  if (state.status === 'error') return <ErrorState message="This client could not be loaded." onRetry={reload}/>;
  if (state.status === 'missing') return <EmptyState level={1} title="Client not found" action={<button type="button" className="button secondary" onClick={back}>See all clients</button>}>
    They may have been deleted, or belong to another account.</EmptyState>;
  const {contact, profile, waysKnown} = state;
  return <section className="client-page" aria-labelledby="client-name">
    <BarAction><button type="button" className="icon-button" aria-label="Client settings" title="Client settings" aria-haspopup="dialog" onClick={() => setSettings(true)}><Icon as={Settings2} size={20}/></button></BarAction>
    <header className="client-card">
      <Avatar name={contact.name} size="lg"/>
      <h1 id="client-name" dir="auto" ref={heading}>{contact.name}</h1>
      {contact.email && <p dir="auto"><Address email={contact.email}/></p>}
      {contact.phone && <p dir="ltr">{shownPhone(contact.phone)}</p>}
      {!contact.email && !contact.phone && <button type="button" className="link-button" onClick={() => setSettings(true)}>Add a phone number or email</button>}
      <ClientWays client={contact}/>
      <button type="button" className="button primary" onClick={() => onInvoiceClient({...contact, design: profile?.design ?? null})}><Icon as={Plus} size={18}/>New invoice</button>
    </header>
    {profile ? <>
      <ClientMoney money={profile.money}/>
      <ClientReminders owner={owner} client={contact} profile={profile} onOpen={onOpen} onSettings={() => setSettings(true)}/>
      <ClientDesignRow owner={owner} client={contact} design={profile.design} onSaved={reload}/>
      <ClientRecords owner={owner} profile={profile} onChange={next => { show(next); refreshPlans(); }}/>
    </> : <div className="card"><EmptyState level={2} small title={paid ? 'History isn’t available yet' : 'See what they paid and owe'}
        action={paid ? undefined : <button type="button" className="button secondary" onClick={() => onOpen({view: 'premium'})}>Compare plans</button>}>
        {paid ? 'Payments and activity appear here once your account can save whole invoices.' : 'Premium keeps each client’s invoices, payments and own invoice design.'}</EmptyState></div>}
    {settings && <ContactDialog owner={owner} paid={paid} contact={contact} waysKnown={waysKnown} onClose={() => setSettings(false)}
      onSaved={() => { setSettings(false); reload(); refreshPlans(); toast('Client saved', 'success'); }}
      onDeleted={() => { setSettings(false); back(); toast('Client deleted', 'success'); }}/>}
  </section>;
}
