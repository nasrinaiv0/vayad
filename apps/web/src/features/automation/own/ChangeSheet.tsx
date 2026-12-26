import {useState} from 'react';
import {Dialog} from '../../../components/ui/Dialog';
import {useToast} from '../../../components/ui/Toast';
import {localToday} from '../../../lib/format';
import type {Route} from '../../../lib/router';
import {OfferList, useChoice} from './OfferList';
import type {Offer} from './ownPlan';
import {StartDone} from './StartDone';
import {useStart, type ReadyOffer} from './useStart';

const doneFor = (count: number) => count === 0 ? 'Nothing changed' : count === 1 ? 'Changed for 1 invoice' : `Changed for ${count} invoices`;

/** Gives the map to reminders that are running. It asks first, invoice by invoice, because it replaces what was planned. */
export function ChangeSheet({owner, changes, onClose, onOpen}: {owner: string; changes: readonly Offer[]; onClose: () => void; onOpen: (route: Route) => void}) {
  const {work, start} = useStart(owner);
  // The running plans change while this works through them. The question stays the one that was asked.
  const [offers] = useState(changes), choice = useChoice(offers), {chosen} = choice;
  const [today] = useState(localToday), toast = useToast();
  /** After midnight the days are other ones, and the question has to be asked again. */
  function begin(chosen: readonly ReadyOffer[], shown: readonly Offer[], before: readonly ReadyOffer[] = []) {
    if (localToday() === today) { void start(chosen, shown, before); return; }
    toast('It’s a new day. Look at the new dates first.', 'info');
    onClose();
  }
  if (work.at === 'done') return <StartDone {...work} today={today} title={doneFor(work.started.length)} onClose={onClose} onRetry={again => begin(again, again, work.started)}
    onHome={() => { onClose(); onOpen({view: 'home'}); }}/>;
  const busy = work.at === 'starting';
  const label = busy ? `Changing ${work.done + 1} of ${work.total}…` : chosen.length === 0 ? 'Choose an invoice' : chosen.length === 1 ? 'Use for 1 invoice' : `Use for ${chosen.length} invoices`;
  return <Dialog open size="md" title="Use for running reminders?" busy={busy} onClose={onClose}
    description="These days and words replace every message you haven’t sent yet. What you sent stays in the history."
    footer={<div className="button-row stretch"><button type="button" className="button secondary" disabled={busy} onClick={onClose}>Keep as they are</button>
      <button type="button" className="button primary" disabled={busy || !chosen.length} onClick={() => begin(chosen, offers)}>{label}</button></div>}>
    <div className="start-sheet" inert={busy}><OfferList choice={choice} heading="These stay as they are"/></div>
  </Dialog>;
}
