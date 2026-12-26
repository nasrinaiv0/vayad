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
import type {Scope} from '../collection';
import type {Plan} from '../planModel';
import {mapProblem, offerFor, remindersOf, type Offer} from './ownPlan';
import {StartDone} from './StartDone';
import {nameOf, StartRow, StoppedRow} from './StartRow';
import {useOpenInvoices, useStart, type ReadyOffer} from './useStart';

const LONGEST_MS = 15_000;
const isReady = (offer: Offer): offer is ReadyOffer => offer.status === 'ready';
const ACTION: Partial<Record<Offer['status'], string>> = {missing: 'Add it', unknown: 'Add client', passed: 'Plan reminders'};

/** Every unpaid invoice of the chosen clients, with its days. Nothing starts before the one button is pressed. */
export function StartSheet({owner, plan, scope, onClose, onOpen}: {owner: string; plan: Plan; scope: Scope; onClose: () => void; onOpen: (route: Route) => void}) {
  const {plans, reload} = usePlans(owner);
  const {found, again} = useOpenInvoices(owner, scope);
  const {work, start} = useStart(owner);
  const {assertCurrent} = useDeviceRecords();
  const toast = useToast();
  const [today] = useState(localToday);
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const [editing, setEditing] = useState<ClientCard | null>(null);
  const [adding, setAdding] = useState(false);
  const reminders = useMemo(() => remindersOf(plan), [plan]), problem = mapProblem(reminders);
  const offers = useMemo(() => found.status === 'ready' && plans.status === 'ready'
    ? found.rows.map(({invoice, client}) => offerFor(invoice, client, reminders, plans.plans, today)) : null, [found, plans, reminders, today]);

  if (work.at === 'done') return <StartDone {...work} today={today} onClose={onClose} onRetry={() => void start(work.failed.map(({offer}) => offer), work.started)}
    onHome={() => { onClose(); onOpen({view: 'home'}); }}/>;

  const ready = offers?.filter(isReady) ?? [], chosen = ready.filter(({invoice}) => !off.has(invoice.root_id));
  const stopped = offers?.filter(offer => !isReady(offer)) ?? [];
  const busy = work.at === 'starting';
  const toggle = (id: string, on: boolean) => setOff(old => { const next = new Set(old); if (on) next.delete(id); else next.add(id); return next; });

  async function act(offer: Offer) {
    if (offer.status === 'missing' && offer.client) setEditing(offer.client);
    else if (offer.status === 'passed' && offer.client) { onClose(); onOpen({view: 'client', id: offer.client.id}); }
    else if (offer.status === 'unknown') {
      setAdding(true);
      try {
        await addCard({owner, paid: true, assertDeviceSession: assertCurrent}, {...newCard(), name: nameOf(offer)}, AbortSignal.timeout(LONGEST_MS));
        again();
      } catch { toast('Vayad couldn’t add this client. Try again.', 'error'); }
      setAdding(false);
    }
  }
  const retry = () => { again(); if (plans.status === 'error') void reload().catch(() => { /* the sheet says so */ }); };
  const label = work.at === 'starting' ? `Starting ${work.done + 1} of ${work.total}…` : chosen.length === 0 ? 'Choose an invoice' : chosen.length === 1 ? 'Start for 1 invoice' : `Start for ${chosen.length} invoices`;
  return <><Dialog open size="md" title="Start reminders" busy={busy} onClose={onClose}
    {...(ready.length ? {footer: <><p className="fine-print">On each day the message is ready, and you send it yourself. Reminders stop when the invoice is paid.</p>
      <button type="button" className="button primary block" disabled={busy || !chosen.length || !!problem} onClick={() => void start(chosen)}>{label}</button></>} : {})}>
    {found.status === 'error' || plans.status === 'error' ? <ErrorState message="Your invoices couldn’t be loaded." onRetry={retry}/>
      : !offers ? <LoadingRegion label="Loading your unpaid invoices"><RowsSkeleton rows={4} end={false}/></LoadingRegion>
      : !offers.length ? <EmptyState small title="Nothing to collect" action={<button type="button" className="button secondary" onClick={() => { onClose(); onOpen({view: 'invoices'}); }}>Open Invoices</button>}>
          The clients you chose have no unpaid invoices.</EmptyState>
      : <div className="start-sheet" inert={busy}>
        {problem && <p role="alert" className="inline-error">{problem}</p>}
        {ready.length > 1 && <div className="scope-tools"><span role="status">{chosen.length} of {ready.length} chosen</span>
          <button type="button" className="link-button" onClick={() => setOff(chosen.length ? new Set(ready.map(({invoice}) => invoice.root_id)) : new Set())}>{chosen.length ? 'Clear' : 'Choose all'}</button></div>}
        {ready.length > 0 && <ul className="start-list" aria-label="Ready to start">{ready.map(offer => <StartRow key={offer.invoice.root_id} offer={offer}
          checked={!off.has(offer.invoice.root_id)} onChange={on => toggle(offer.invoice.root_id, on)}/>)}</ul>}
        {stopped.length > 0 && <section aria-labelledby="start-stopped"><h3 id="start-stopped">{ready.length ? 'Not included' : 'Nothing can start yet'}</h3>
          <ul className="start-list">{stopped.map(offer => <StoppedRow key={offer.invoice.root_id} offer={offer} action={ACTION[offer.status] ?? ''} disabled={adding} onAct={() => void act(offer)}/>)}</ul></section>}
      </div>}
  </Dialog>
    {editing && <ContactDialog owner={owner} paid contact={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); again(); }}/>}
  </>;
}
