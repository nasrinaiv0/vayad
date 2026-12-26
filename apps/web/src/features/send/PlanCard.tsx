import {useState, type ReactNode} from 'react';
import {Check, Ellipsis, Minus, Pause, Play, Trash} from 'lucide-react';
import {MenuButton} from '../../components/ui/MenuButton';
import {Badge, Icon} from '../../components/ui/primitives';
import {dotted, formatDate, localToday} from '../../lib/format';
import {t} from '../../lib/i18n';
import {channelLabel} from '../automation/channels';
import {resultText} from '../channels/whyYou';
import {fromDue} from './planDays';
import type {MessagePlan, PlannedMessage} from './plans';
import {PlanTimeline, type TimelineItem} from './PlanTimeline';
import {labelOf} from './reminderMessage';

const BADGE: Record<MessagePlan['state'], {label: string; tone: 'positive' | 'warning' | 'neutral'}> = {
  running: {label: 'On', tone: 'positive'}, paused: {label: 'Paused', tone: 'warning'}, finished: {label: 'Finished', tone: 'neutral'},
  paid: {label: 'Paid', tone: 'positive'}, archived: {label: 'Stopped', tone: 'neutral'}, opted_out: {label: 'Stopped', tone: 'neutral'},
};
/** Why nothing more becomes ready, or when it will stop. */
const NOTE: Record<MessagePlan['state'], string> = {
  running: 'Reminders stop when nothing is left to pay.', paused: 'Nothing gets ready until you continue.', finished: 'Every message was sent or skipped.',
  paid: 'Nothing is left to pay, so the reminders stopped.', archived: 'This invoice is in your archive, so the reminders stopped.', opted_out: 'This client doesn’t want reminders.',
};

function itemOf(step: PlannedMessage, plan: MessagePlan): TimelineItem {
  const app = channelLabel(step.channel), title = formatDate(step.send_on), key = String(step.position);
  const day = step.settled_at ? localToday(new Date(step.settled_at)) : step.send_on;
  // What Vayad sent by itself is never told as something the person did.
  if (step.result) {
    const detail = resultText(step.result, step.channel, app, formatDate(day, 'short'));
    return step.result === 'accepted' ? {key, title, dot: <Icon as={Check} size={17}/>, tone: 'done', detail} : {key, title, dot: step.position, detail};
  }
  if (step.status === 'sent') {
    return {key, title, dot: <Icon as={Check} size={17}/>, tone: 'done', detail: dotted(`You sent it on ${formatDate(day, 'short')}`, app)};
  }
  if (step.status === 'skipped') return {key, title, dot: <Icon as={Minus} size={17}/>, detail: dotted('Skipped', app)};
  if (step.automatic) return {key, title, dot: step.position, detail: dotted(t('Vayad sends this one'), app)};
  return step.position === plan.ready ? {key, title, dot: step.position, tone: 'next', detail: dotted('Ready to send', app)}
    : {key, title, dot: step.position, detail: dotted(fromDue(step.send_on, plan.due_date), app)};
}

/** One plan as it stands: what was sent, what comes next, and how to stop it. */
export function PlanCard({plan, busy, onPause, onContinue, onRemove, children}: {
  plan: MessagePlan; busy: boolean; onPause: () => void; onContinue: () => void; onRemove: () => void;
  /** What else belongs to a plan that is running or paused. */
  children?: ReactNode;
}) {
  const [all, setAll] = useState(false);
  const {label, tone} = BADGE[plan.state];
  const items = plan.steps.map(step => itemOf(step, plan));
  const next = plan.steps.findIndex(step => step.position === (plan.ready ?? plan.steps.find(({status}) => status === 'planned')?.position));
  const active = plan.state === 'running' || plan.state === 'paused';
  const short = active && next >= 0 ? items.slice(next, next + 1) : [];
  const name = labelOf(plan);
  return <article className="plan-card" aria-label={`Reminders for ${name}`} aria-busy={busy}>
    <header><h3>{name}</h3><Badge tone={tone}>{label}</Badge>
      <MenuButton label={`More for the reminders of ${name}`} icon={Ellipsis} className="in-row" items={[
        ...(plan.state === 'running' ? [{label: 'Pause', icon: Pause, act: onPause}] : plan.state === 'paused' ? [{label: 'Continue', icon: Play, act: onContinue}] : []),
        {label: 'Remove', icon: Trash, danger: true, act: onRemove}]}/></header>
    {(all || short.length > 0) && <PlanTimeline label={all ? 'All reminders' : 'Next reminder'} items={all ? items : short}/>}
    {active && children}
    <footer><p>{NOTE[plan.state]}</p>
      {items.length > short.length && <button type="button" className="link-button" aria-expanded={all} onClick={() => setAll(on => !on)}>{all ? 'Show less' : `Show all ${items.length}`}</button>}</footer>
  </article>;
}
