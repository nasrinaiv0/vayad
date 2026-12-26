import {useId} from 'react';
import {CHANNELS, channelLabel} from '../automation/channels';
import {wayTo} from './apps';
import type {Device, Reach} from './links';
import {lastDay, type PlanDay} from './planDays';
import {LONGEST_WORDS} from './WriteStep';

/** One day of a plan: when, through which app, and what it says. */
export function PlanDayFields({day, today, to, client, device, onChange}: {
  day: PlanDay; today: string; to: Reach; client: string; device: Device; onChange: (day: PlanDay) => void;
}) {
  const id = useId();
  const way = wayTo(day.channel, to, {text: '', short: '', subject: ''}, device);
  const hint = 'missing' in way ? `Vayad asks how to reach ${client || 'them'} there when this one is ready.`
    : 'unavailable' in way ? 'Open Vayad on your phone when this one is ready.' : '';
  return <div className="form-stack">
    <label className="field"><span className="field-label">Day</span>
      <input type="date" data-autofocus required min={today} max={lastDay(today)} value={day.send_on} onChange={event => onChange({...day, send_on: event.target.value})}/></label>
    <div className="field"><label className="field-label" htmlFor={id}>App</label>
      <select id={id} value={day.channel} aria-describedby={hint ? id + 'hint' : undefined}
        onChange={event => onChange({...day, channel: CHANNELS.find(({value}) => value === event.target.value)?.value ?? day.channel})}>
        {CHANNELS.map(({value}) => <option key={value} value={value}>{channelLabel(value)}</option>)}</select>
      {hint && <p id={id + 'hint'} className="field-hint">{hint}</p>}</div>
    <label className="field"><span className="field-label">Message</span>
      <textarea rows={5} maxLength={LONGEST_WORDS} dir="auto" value={day.words} onChange={event => onChange({...day, words: event.target.value})}/></label>
    <p className="fine-print">Vayad adds the amount, the due date and how to pay on the day you send it.</p>
  </div>;
}
