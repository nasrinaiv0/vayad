import {Check} from 'lucide-react';
import {Icon} from '../../../components/ui/primitives';
import {dotted, formatDate, formatDecimal, localToday} from '../../../lib/format';
import type {Missing} from '../../send/links';
import type {Offer} from './ownPlan';

const NEEDS: Readonly<Record<Missing, string>> = {email: 'No email address yet.', phone: 'No phone number yet.', messenger: 'No Messenger username yet.',
  instagram: 'No Instagram username yet.', telegram: 'No Telegram username yet.'};
/** Why an invoice can't start, in one sentence. */
function reasonFor(offer: Exclude<Offer, {status: 'ready'}>): string {
  switch (offer.status) {
    case 'started': return 'Reminders are on already.';
    case 'opted_out': return 'This client asked for no reminders.';
    case 'nameless': return 'This invoice has no client yet.';
    case 'unknown': return 'This client isn’t in your list yet.';
    case 'passed': return 'Every date of this plan has passed.';
    case 'far': return 'It’s due more than two years from now.';
    case 'missing': return NEEDS[offer.way];
  }
}
export const nameOf = ({invoice}: Offer): string => invoice.client_name || 'No client';
export const numberOf = ({invoice}: Offer): string => invoice.number || 'No number';

function Facts({offer}: {offer: Offer}) {
  const {currency, balance, due_date} = offer.invoice, day = formatDate(due_date, 'short');
  return <><strong dir="auto">{nameOf(offer)}</strong>
    <small>{dotted(numberOf(offer), formatDecimal(currency, balance), due_date < localToday() ? `was due ${day}` : `due ${day}`)}</small></>;
}

/** One invoice that can start: the days its messages come, and a check to leave it out. */
export function StartRow({offer, checked, onChange}: {offer: Extract<Offer, {status: 'ready'}>; checked: boolean; onChange: (checked: boolean) => void}) {
  const today = localToday(), {passed} = offer;
  return <li className="start-row" data-off={!checked || undefined}>
    <label><input type="checkbox" checked={checked} onChange={event => onChange(event.target.checked)}/>
      <span className="start-box" aria-hidden="true"><Icon as={Check} size={15}/></span><span className="row-main"><Facts offer={offer}/></span></label>
    <ul className="start-days" aria-label={`Messages for ${nameOf(offer)}, ${numberOf(offer)}`}>{offer.steps.map(({send_on}) =>
      <li key={send_on} data-today={send_on === today || undefined}>{send_on === today ? 'Today' : formatDate(send_on, 'short')}</li>)}</ul>
    {passed > 0 && <p>{passed === 1 ? '1 date has passed and is left out.' : `${passed} dates have passed and are left out.`}</p>}
  </li>;
}

/** One invoice that can't start, why, and what helps. */
export function StoppedRow({offer, action, disabled, onAct}: {offer: Exclude<Offer, {status: 'ready'}>; action: string; disabled: boolean; onAct: () => void}) {
  return <li className="start-row start-stopped"><span className="row-main"><Facts offer={offer}/><small className="start-reason">{reasonFor(offer)}</small></span>
    {action && <button type="button" className="button secondary small" disabled={disabled} onClick={onAct}>{action}<span className="visually-hidden"> for {nameOf(offer)}</span></button>}</li>;
}
