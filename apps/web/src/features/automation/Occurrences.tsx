import {instantParts} from '../../lib/format';
import type {Forecast} from './forecast';

const DAY = 86_400_000;
/** Where a reminder falls against the due date, in the words people use. */
function againstDue(date: string, due: string): string {
  const days = Math.round((Date.parse(date) - Date.parse(due)) / DAY);
  if (days === 0) return 'On the due date';
  const size = Math.abs(days);
  return `${size} ${size === 1 ? 'day' : 'days'} ${days < 0 ? 'before due' : 'overdue'}`;
}

/** The reminders a rule would send, each as a calendar leaf with its local time. */
export function Occurrences({forecast, due, zone}: {forecast: Forecast; due: string; zone: string}) {
  return <ol className="timeline occurrences">{forecast.occurrences.map(o => {
    const local = instantParts(o.local, zone);
    const utcDay = o.utc.slice(0, 10), utcTime = o.utc.slice(11, 16);
    // The day is said only when it differs from the local one; screen readers always hear it in full.
    const sameDay = utcDay === local.date;
    return <li key={o.step_index}>
      <span className="date-leaf"><b>{local.day}</b> <small>{local.month}</small></span>
      <span className="timeline-body"><strong>{o.step_name}</strong>
        <small>{againstDue(local.date, due)}</small>
        {o.note && <small>{o.note}</small>}
      </span>
      <span className="occurrence-time"><strong>{local.weekday} {local.time}</strong>
        <small><span className={sameDay ? 'visually-hidden' : undefined}>{utcDay} </span>{utcTime} UTC</small></span>
    </li>;
  })}</ol>;
}
