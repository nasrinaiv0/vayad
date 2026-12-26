import {BellRing, CalendarCheck, CalendarClock, CircleStop, Clock, GitBranch, ListChecks, MailClock, MessageCircleQuestionMark, Plus, TriangleExclamationPoint} from 'lucide-react';
import {Icon, type IconType} from '../../components/ui/primitives';
import {channelLabel} from './channels';
import type {MapStep} from './mapShape';
import {isMessage, mainAction, sends} from './planModel';
import {whenLabel, type Action} from './ruleModel';

/** The few words a small card has room for. The sheet and the list say it in full. */
export const SHORT_ACTION: Readonly<Record<Action, string>> = {
  send_invoice: 'Send', send_reminder: 'Remind', send_due_notice: 'Remind', send_final_notice: 'Remind',
  notify_owner: 'Tell me', request_review: 'Ask me', record_activity: 'Note', stop: 'Stop',
};

function stepLook({step, branches}: MapStep, answer: Action | undefined): {icon: IconType; tone: 'before' | 'on' | 'after' | 'quiet'} {
  const {anchor, offset_days: day} = step.schedule;
  if (branches.length) return {icon: GitBranch, tone: 'on'};
  const action = mainAction(step, answer);
  if (action === 'notify_owner') return {icon: BellRing, tone: 'on'};
  if (action === 'request_review') return {icon: MessageCircleQuestionMark, tone: 'after'};
  if (action === 'stop') return {icon: CircleStop, tone: 'quiet'};
  if (action === 'record_activity') return {icon: ListChecks, tone: 'quiet'};
  if (anchor === 'due_date' && day === 0) return {icon: CalendarCheck, tone: 'on'};
  return day < 0 ? {icon: CalendarClock, tone: 'before'} : {icon: Clock, tone: 'after'};
}

/** What a step does when that isn't "send an email", which is what every other card does. */
export function doesLabel({step, branches}: MapStep, answer: Action | undefined): string {
  if (sends(step) && step.channel && step.channel !== 'email') return channelLabel(step.channel);
  const action = mainAction(step, answer);
  return branches.length || isMessage(action) ? '' : action === 'record_activity' ? 'Check only' : SHORT_ACTION[action];
}

interface StepProps { item: MapStep; answer: Action | undefined; problem: boolean; onOpen: (index: number) => void;
  /** A person sends these themselves, on the day and with the app the card names. No hour is part of it. */
  own: boolean }
/** Email is what a step without an app means. */
const appOf = ({step}: MapStep) => channelLabel(step.channel ?? 'email');

export function StepCard({item, own, answer, problem, onOpen}: StepProps) {
  const {icon, tone} = stepLook(item, answer), does = own ? '' : doesLabel(item, answer);
  return <button type="button" className="map-step" data-box={'step-' + item.key} data-tone={tone} data-step={item.key} data-problem={problem || undefined}
    aria-haspopup="dialog" title={item.step.name} onClick={() => onOpen(item.index)}>
    <Icon as={problem ? TriangleExclamationPoint : icon} size={20}/>
    <strong>{whenLabel(item.step.schedule)}</strong>
    <small>{own ? appOf(item) : item.step.schedule.local_time}</small>
    {does && <small className="map-does">{does}</small>}
    <span className="visually-hidden">{!own && item.step.name}{problem && '. Needs a change'}</span>
  </button>;
}

/** The day 30 step keeps the place it has on the owner's map: the end of "Still due". */
export function DueCard({item, own, answer, problem, active, hint, onOpen}: StepProps & {active: boolean; hint: string | undefined}) {
  const does = own ? appOf(item) : doesLabel(item, answer), {offset_days: day} = item.step.schedule;
  return <button type="button" className="map-outcome" data-box={'step-' + item.key} data-step={item.key} data-outcome="outstanding" data-problem={problem || undefined}
    aria-haspopup="dialog" aria-current={active ? 'step' : undefined} title={item.step.name} onClick={() => onOpen(item.index)}>
    <span className="outcome-icon"><Icon as={problem ? TriangleExclamationPoint : MailClock} size={19}/></span><strong>Still due</strong>
    <small>{hint ?? (day > 0 ? `Day ${day}` : whenLabel(item.step.schedule))}</small>
    {does && <small className="map-does">{does}</small>}
    <span className="visually-hidden">{!own && item.step.name}{problem && '. Needs a change'}</span>
  </button>;
}

export function Branches({item, onOpen}: {item: MapStep; onOpen: (index: number) => void}) {
  if (!item.branches.length) return null;
  return <div className="map-branches" role="group" aria-label={'Checks in ' + item.step.name}>
    {item.branches.map((branch, i) => <button key={i} type="button" className="map-branch" data-box={`branch-${item.key}-${i}`} aria-haspopup="dialog"
      title={branch.full} onClick={() => onOpen(item.index)}>
      <span className="branch-word">{branch.word}</span><strong>{branch.short}</strong><small>{SHORT_ACTION[branch.action]}</small>
    </button>)}
  </div>;
}

export function MapPlus({label, box, onAdd}: {label: string; box?: string | undefined; onAdd: () => void}) {
  return <button type="button" className="map-plus" aria-haspopup="dialog" aria-label={label} title={label} onClick={onAdd}>
    <span data-box={box}><Icon as={Plus} size={15}/></span>
  </button>;
}
