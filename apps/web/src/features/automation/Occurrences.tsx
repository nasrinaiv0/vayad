import {instantParts} from '../../lib/format';
import {channelLabel} from './channels';
import type {Example} from './example';
import type {Forecast} from './forecast';
import {MessageText} from './MessageText';
import {answerAction, isMessage, mainAction} from './planModel';
import type {RuleInput} from './ruleModel';

const DAY = 86_400_000;
/** Where a reminder falls against the due date, in the words people use. */
function againstDue(date: string, due: string): string {
  const days = Math.round((Date.parse(date) - Date.parse(due)) / DAY);
  if (days === 0) return 'On the due date';
  const size = Math.abs(days);
  return `${size} ${size === 1 ? 'day' : 'days'} ${days < 0 ? 'before due' : 'overdue'}`;
}

/** Every step as a calendar leaf with its local time, and the words of the message it would send. */
export function Occurrences({forecast, due, rule, example}: {forecast: Forecast; due: string; rule: RuleInput; example: Example}) {
  const answer = answerAction(rule), checked = forecast.check ?? undefined;
  return <ol className="timeline occurrences">{forecast.occurrences.map(o => {
    const local = instantParts(o.local, rule.timezone), step = rule.steps[o.step_index]!;
    const action = mainAction(step, answer);
    const planned = isMessage(action) ? step.channel : undefined;
    const waiting = planned && checked && !checked.channels.some(c => c.channel === planned && c.ready);
    return <li key={o.step_index}>
      <span className="date-leaf"><b>{local.day}</b> <small>{local.month}</small></span>
      <span className="timeline-body"><strong>{o.step_name}</strong>
        <small>{againstDue(local.date, due)}{planned && ' · ' + channelLabel(planned)}</small>
        {o.note && <small>{o.note}</small>}
        {waiting && <small>Not available yet. Nothing is sent.</small>}
      </span>
      <span className="occurrence-time"><strong>{local.weekday} {local.time}</strong></span>
      {isMessage(action) && <MessageText action={action} messages={checked?.messages} example={example}/>}
    </li>;
  })}</ol>;
}
