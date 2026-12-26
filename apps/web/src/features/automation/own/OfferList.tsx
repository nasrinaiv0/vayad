import {useState} from 'react';
import type {Offer} from './ownPlan';
import {StartRow, StoppedRow} from './StartRow';
import type {ReadyOffer} from './useStart';

const isReady = (offer: Offer): offer is ReadyOffer => offer.status === 'ready';

/** Every invoice that can start is chosen until the person takes its check away. */
export function useChoice(offers: readonly Offer[] | null) {
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const ready = offers?.filter(isReady) ?? [], stopped = offers?.filter(offer => !isReady(offer)) ?? [];
  const chosen = ready.filter(({invoice}) => !off.has(invoice.root_id));
  const toggle = (id: string, on: boolean) => setOff(old => { const next = new Set(old); if (on) next.delete(id); else next.add(id); return next; });
  const toggleAll = () => setOff(chosen.length ? new Set(ready.map(({invoice}) => invoice.root_id)) : new Set());
  return {ready, chosen, stopped, isOff: (id: string) => off.has(id), toggle, toggleAll};
}

/** The invoices that can start, each with its days, and below them the ones that can't, each with the reason. */
export function OfferList({choice: {ready, chosen, stopped, isOff, toggle, toggleAll}, heading, actions = {}, disabled = false, onAct}: {
  choice: ReturnType<typeof useChoice>; heading: string; actions?: Partial<Record<Offer['status'], string>>; disabled?: boolean; onAct?: (offer: Offer) => void;
}) {
  return <>
    {ready.length > 1 && <div className="scope-tools"><span role="status">{chosen.length} of {ready.length} chosen</span>
      <button type="button" className="link-button" onClick={toggleAll}>{chosen.length ? 'Clear' : 'Choose all'}</button></div>}
    {ready.length > 0 && <ul className="start-list" aria-label="Ready to start">{ready.map(offer => <StartRow key={offer.invoice.root_id} offer={offer}
      checked={!isOff(offer.invoice.root_id)} onChange={on => toggle(offer.invoice.root_id, on)}/>)}</ul>}
    {stopped.length > 0 && <section aria-labelledby="start-stopped"><h3 id="start-stopped">{heading}</h3>
      <ul className="start-list">{stopped.map(offer => <StoppedRow key={offer.invoice.root_id} offer={offer} action={onAct ? actions[offer.status] ?? '' : ''} disabled={disabled} onAct={() => onAct?.(offer)}/>)}</ul></section>}
  </>;
}
