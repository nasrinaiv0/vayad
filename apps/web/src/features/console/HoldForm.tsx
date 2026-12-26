import {useState, type ReactNode} from 'react';
import {formatDate, localToday} from '../../lib/format';
import {HOLD_REASONS, type HoldReason, type PrivacyRequest} from './consoleData';

const DAY_MS = 86_400_000;
const inDays = (days: number) => localToday(new Date(Date.now() + days * DAY_MS));
const isReason = (value: string): value is HoldReason => Object.hasOwn(HOLD_REASONS, value);

/** A hold always has a reason and a day to look again, so that no request waits forever. */
export function HoldForm({request, busy, back, onHold}: {
  request: PrivacyRequest; busy: boolean; back: ReactNode; onHold: (reason: HoldReason, until: string) => void;
}) {
  const [reason, setReason] = useState('');
  const [until, setUntil] = useState(() => inDays(14));
  return <form className="panel-stack" onSubmit={event => { event.preventDefault(); if (isReason(reason)) onHold(reason, until); }}>
    <label className="field"><span className="field-label">Why it has to wait</span>
      <select value={reason} required onChange={event => setReason(event.target.value)}>
        <option value="" disabled>Choose a reason</option>
        {Object.entries(HOLD_REASONS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
    <label className="field"><span className="field-label">Look at it again on</span>
      <input type="date" value={until} min={inDays(1)} max={inDays(1000)} required onChange={event => setUntil(event.target.value)}/></label>
    <p className="fine-print">They see “On hold”, not the reason. Email them the reason {localToday() < request.due_on ? 'before ' + formatDate(request.due_on) : 'today'}.</p>
    <div className="button-row stretch">{back}<button type="submit" className="button primary" disabled={busy || !isReason(reason)}>Put on hold</button></div>
  </form>;
}
