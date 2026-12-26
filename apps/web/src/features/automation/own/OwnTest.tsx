import {useState} from 'react';
import {Badge, Segmented} from '../../../components/ui/primitives';
import type {components} from '../../../schema';
import {addDays} from '../../../lib/draft';
import {instantParts, localToday} from '../../../lib/format';
import {channelLabel} from '../channels';
import type {Plan} from '../planModel';
import {remindersOf} from './ownPlan';

const CASES = [{value: 'unpaid', label: 'Unpaid'}, {value: 'partial', label: 'Partly paid'}, {value: 'paid', label: 'Paid'}, {value: 'reply', label: 'Replied'}] as const;
export type Case = typeof CASES[number]['value'];
const RESULT: Readonly<Record<Case, {path: 'outstanding' | 'paid' | 'review'; badge: string; text: string}>> = {
  unpaid: {path: 'outstanding', badge: 'Ready to send', text: 'Each message is ready on its day.'},
  partial: {path: 'outstanding', badge: 'Ready to send', text: 'Each message asks only for the rest.'},
  paid: {path: 'paid', badge: 'Not needed', text: 'The invoice is paid, so the reminders stop.'},
  reply: {path: 'review', badge: 'You decide', text: 'Read the answer first. Then send, skip or pause.'},
};
export const caseLabel = (now: Case) => CASES.find(({value}) => value === now)!.label;

/** One made-up invoice that goes through the plan, for the list below and the light on the map. */
export function useOwnTest({rule}: Plan) {
  const [due, setDue] = useState(() => addDays(localToday(), 14));
  const [now, setCase] = useState<Case>('unpaid');
  const {path} = RESULT[now];
  const results = rule.steps.map(({name}, step_index): components['schemas']['SimulatedStep'] =>
    ({step: name, step_index, path, action: 'send_reminder', branch: 'clause 1', blocked_by_safety: null, profile_checkpoint: null}));
  return {due, setDue, now, setCase, results};
}

/** Shows what would happen. It starts and sends nothing. */
export function OwnTest({test: {due, setDue, now, setCase}, plan}: {test: ReturnType<typeof useOwnTest>; plan: Plan}) {
  const {path, badge, text} = RESULT[now];
  return <section className="card preview-panel" aria-labelledby="own-test">
    <div className="section-header"><h3 id="own-test">Test</h3><Badge>Sends nothing</Badge></div>
    <div className="test-cases">
      <Segmented label="What the invoice looks like" value={now} onChange={setCase} options={CASES}/>
      <p className="fine-print" role="status">{text}</p>
      <label className="field"><span className="field-label">Due date</span><input type="date" value={due} onChange={({target: {value}}) => { if (value) setDue(value); }}/></label>
    </div>
    <ol className="timeline occurrences">{remindersOf(plan).map(({key, day, app}, i) => {
      const {day: number, month} = instantParts(addDays(due, day) + 'T12:00:00Z', 'UTC');
      return <li key={key}><span className="date-leaf"><b>{number}</b> <small>{month}</small></span>
        <span className="timeline-body"><strong>{plan.rule.steps[i]?.name}</strong><small>{channelLabel(app)}</small></span>
        <Badge tone={path === 'outstanding' ? 'positive' : 'neutral'}>{badge}</Badge></li>;
    })}</ol>
  </section>;
}
