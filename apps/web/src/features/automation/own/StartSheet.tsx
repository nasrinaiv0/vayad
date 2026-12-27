import {useMemo, useState} from 'react';
import {Dialog} from '../../../components/ui/Dialog';
import {EmptyState, ErrorState} from '../../../components/ui/primitives';
import {LoadingRegion, RowsSkeleton} from '../../../components/ui/Skeletons';
import {useToast} from '../../../components/ui/Toast';
import {useDeviceRecords} from '../../../lib/deviceRecords';
import {localToday} from '../../../lib/format';
import type {Route} from '../../../lib/router';
import {addCard} from '../../clients/clientCards';
import {ContactDialog} from '../../clients/ContactDialog';
import {newCard, type ClientCard} from '../../clients/contacts';
import {usePlans} from '../../send/usePlans';
import type {Plan} from '../planModel';
import type {Wanted} from './openInvoices';
import {mapProblem, offerFor, remindersOf, type Offer} from './ownPlan';
import {StartDone} from './StartDone';
import {OfferList, useChoice} from './OfferList';
import {useOpenInvoices, useStart, type ReadyOffer} from './useStart';

const LONGEST_MS = 15_000;
const onFor = (count: number) => count === 0 ? 'Nothing started' : count === 1 ? 'Reminders are on for 1 invoice' : `Reminders are on for ${count} invoices`;
const ACTION: Partial<Record<Offer['status'], string>> = {missing: 'Add it', unknown: 'Add client', passed: 'Start reminders'};

/** The unpaid invoices of the chosen clients, or the one that is open, with their days. Nothing starts before the one button is pressed. */
export function StartSheet({owner, plan, wanted, onClose, onOpen}: {owner: string; plan: Plan; wanted: Wanted; onClose: () => void; onOpen: (route: Route) => void}) {
  const {plans, reload} = usePlans(owner);
  const {found, again} = useOpenInvoices(owner, wanted);
  const {work, start, back} = useStart(owner);
  const {assertCurrent} = useDeviceRecords();
  const toast = useToast();
  const [today, setToday] = useState(localToday);
  const [editing, setEditing] = useState<ClientCard | null>(null);
  const [adding, setAdding] = useState(false);
  const reminders = useMemo(() => remindersOf(plan), [plan]), problem = mapProblem(reminders);
  const current = useMemo(() => found.status === 'ready' && plans.status === 'ready'
    ? found.rows.map(({invoice, client}) => offerFor(invoice, client, reminders, plans.plans, today)) : null, [found, plans, reminders, today]);
  const offers = work.at === 'starting' ? work.shown : current, choice = useChoice(offers);

  /** After midnight the days are worked out again, and the person sees them before anything starts. */
  function begin(chosen: readonly ReadyOffer[], shown: readonly Offer[], before: readonly ReadyOffer[] = []) {
    const now = localToday();
    if (now === today) { void start(chosen, shown, before); return; }
    setToday(now);
    back();
    toast('It’s a new day. Check the dates, then start.', 'info');
  }
  if (work.at === 'done') return <StartDone {...work} today={today} title={onFor(work.started.length)} onClose={onClose} onRetry={again => begin(again, again, work.started)}
    onHome={() => { onClose(); onOpen({view: 'home'}); }}/>;

  const {ready, chosen} = choice, busy = work.at === 'starting';

  async function act(offer: Offer) {
    if (offer.status === 'missing' && offer.client) setEditing(offer.client);
    else if (offer.status === 'passed' && offer.client) { onClose(); onOpen({view: 'client', id: offer.client.id}); }
    else if (offer.status === 'unknown') {
      setAdding(true);
      try {
        await addCard({owner, paid: true, assertDeviceSession: assertCurrent}, {...newCard(), name: offer.invoice.client_name.trim()}, AbortSignal.timeout(LONGEST_MS));
        again();
      } catch { toast('Vayad couldn’t add this client. Try again.', 'error'); }
      setAdding(false);
    }
  }
  const retry = () => { again(); if (plans.status === 'error') void reload().catch(() => { /* the sheet says so */ }); };
  const label = work.at === 'starting' ? `Starting ${work.done + 1} of ${work.total}…` : chosen.length === 0 ? 'Choose an invoice' : chosen.length === 1 ? 'Start for 1 invoice' : `Start for ${chosen.length} invoices`;
  return <><Dialog open size="md" title="Start reminders" busy={busy} onClose={onClose}
    {...(ready.length ? {footer: <><p className="fine-print start-note">On each day the message is ready, and you send it yourself. Reminders stop when the invoice is paid.</p>
      <button type="button" className="button primary block" disabled={busy || !chosen.length || !!problem} onClick={() => begin(chosen, offers ?? [])}>{label}</button></>} : {})}>
    {found.status === 'error' || plans.status === 'error' ? <ErrorState message="Your invoices couldn’t be loaded." onRetry={retry}/>
      : !offers ? <LoadingRegion label="Loading your unpaid invoices"><RowsSkeleton rows={4} end={false}/></LoadingRegion>
      : !offers.length ? <EmptyState small title="Nothing to collect" action={<button type="button" className="button secondary" onClick={() => { onClose(); onOpen({view: 'invoices'}); }}>Open Invoices</button>}>
          {'invoice' in wanted ? 'This invoice is paid or archived, so it needs no reminders.' : 'The clients you chose have no unpaid invoices.'}</EmptyState>
      : <div className="start-sheet" inert={busy}>
        {problem && <p role="alert" className="inline-error">{problem}</p>}
        <OfferList choice={choice} heading={ready.length ? 'Not included' : 'Nothing can start yet'} actions={ACTION} disabled={adding} onAct={offer => void act(offer)}/>
      </div>}
  </Dialog>
    {editing && <ContactDialog owner={owner} paid contact={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); again(); }}/>}
  </>;
}
