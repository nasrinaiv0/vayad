import {useState} from 'react';
import {FilePenLine, FilePlus2, Mail, Wallet} from 'lucide-react';
import {EmptyState, Icon, Segmented, type IconType} from '../../../components/ui/primitives';
import {useToast} from '../../../components/ui/Toast';
import {formatDate, formatDecimal, formatInstant, longAmount} from '../../../lib/format';
import {removePayment, type ClientEstimate, type ClientEvent, type ClientProfile} from './clientProfile';
import {PaymentDialog} from './PaymentDialog';

const STATE: Record<ClientEstimate['state'], {label: string; tone: string}> = {
  due: {label: 'Due', tone: 'warning'}, partly_paid: {label: 'Partly paid', tone: 'warning'}, overdue: {label: 'Overdue', tone: 'danger'},
  paid: {label: 'Paid', tone: 'positive'}, archived: {label: 'Archived', tone: 'neutral'}, nothing_to_pay: {label: 'No amount', tone: 'neutral'},
};
const EVENT: Record<ClientEvent['kind'], {label: string; icon: IconType}> = {
  saved: {label: 'saved', icon: FilePlus2}, updated: {label: 'updated', icon: FilePenLine},
  payment: {label: 'payment recorded', icon: Wallet}, reminder: {label: 'reminder sent', icon: Mail},
};
const UNDO_MS = 15_000;

function Estimates({profile, onPay}: {profile: ClientProfile; onPay: (estimate: ClientEstimate) => void}) {
  if (!profile.estimates.length) return <EmptyState level={2} small art="happy" title="No invoices yet">Choose New invoice above and save it. It appears here with what is left to pay.</EmptyState>;
  return <><ul className="rows">{profile.estimates.map(estimate => {
    const {label, tone} = STATE[estimate.state];
    const open = ['due', 'partly_paid', 'overdue'].includes(estimate.state);
    const amount = formatDecimal(estimate.currency, open ? estimate.balance : estimate.total);
    const row = <>
      <span className="row-main"><strong>{estimate.number || 'Invoice'}</strong><small>{formatDate(estimate.issue_date)} · Due {formatDate(estimate.due_date, 'short')}</small></span>
      <span className="row-end"><strong className="amount">{amount}</strong><span className={'badge badge-' + tone}>{label}</span></span>
    </>;
    return <li key={estimate.id} className="row-item">{open
      ? <button type="button" className="row" data-long={longAmount(amount)} aria-haspopup="dialog" onClick={() => onPay(estimate)}><span className="visually-hidden">Record a payment for </span>{row}</button>
      : <div className="row" data-long={longAmount(amount)}>{row}</div>}</li>;
  })}</ul>
  <p className="fine-print">{profile.estimate_count > profile.estimates.length ? `The latest ${profile.estimates.length} of ${profile.estimate_count}. ` : ''}Tap an open invoice to record a payment.</p></>;
}

function Activity({events, busy, onUndo}: {events: ClientEvent[]; busy: boolean; onUndo: (payment: string) => void}) {
  if (!events.length) return <EmptyState level={2} small title="No activity yet">Saved invoices, payments and reminders are listed here.</EmptyState>;
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return <ol className="timeline">{events.map((event, index) => {
    const {label, icon} = EVENT[event.kind];
    const payment = event.payment_id;
    return <li key={event.at + index} className={event.kind === 'payment' ? 'tone-positive' : undefined}>
      <span className="timeline-dot"><Icon as={icon} size={16}/></span>
      <span className="timeline-body"><strong>{event.label} {label}</strong>
        <small>{event.kind === 'payment' && event.paid_on ? 'Paid ' + formatDate(event.paid_on) : formatInstant(event.at, zone)}</small></span>
      <span className="activity-end">{event.amount && event.currency && <strong className="amount">{formatDecimal(event.currency, event.amount)}</strong>}
        {payment && <button type="button" className="link-button" disabled={busy} aria-label={`Remove this payment for ${event.label}`} onClick={() => onUndo(payment)}>Remove</button>}</span>
    </li>;
  })}</ol>;
}

export function ClientRecords({owner, profile, onChange}: {owner: string; profile: ClientProfile; onChange: (profile: ClientProfile) => void}) {
  const [tab, setTab] = useState<'estimates' | 'activity'>('estimates');
  const [paying, setPaying] = useState<ClientEstimate | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  async function undo(payment: string) {
    if (busy) return;
    setBusy(true);
    try {
      onChange(await removePayment(owner, profile.id, payment, AbortSignal.timeout(UNDO_MS)));
      toast('Payment removed', 'success');
    } catch { toast('Could not remove this payment. Try again.', 'error'); }
    finally { setBusy(false); }
  }
  return <section className="client-records" aria-label="History">
    <Segmented label="History" value={tab} onChange={setTab} options={[{value: 'estimates', label: 'Invoices'}, {value: 'activity', label: 'Activity'}]}/>
    <div className="card list-card">{tab === 'estimates' ? <Estimates profile={profile} onPay={setPaying}/>
      : <Activity events={profile.activity} busy={busy} onUndo={payment => void undo(payment)}/>}</div>
    {paying && <PaymentDialog owner={owner} clientId={profile.id} estimate={paying} onClose={() => setPaying(null)}
      onSaved={next => { setPaying(null); onChange(next); toast('Payment recorded', 'success'); }}/>}
  </section>;
}
