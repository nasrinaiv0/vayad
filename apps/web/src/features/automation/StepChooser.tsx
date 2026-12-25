import {BellRing, CalendarClock, ChevronRight, CircleStop, GitBranch, HandHeart, MailClock, MessageCircleQuestionMark, X} from 'lucide-react';
import {Dialog} from '../../components/ui/Dialog';
import {Icon, type IconType} from '../../components/ui/primitives';
import {answerAction, insertStep, type Plan, type StepKind} from './planModel';
import type {AddPlace} from './CollectionMap';
import {whenLabel, type Action, type Step} from './ruleModel';

const KINDS: ReadonlyArray<{kind: StepKind; label: string; hint: string; icon: IconType}> = [
  {kind: 'reminder', label: 'Reminder', hint: 'A message, only while money is owed', icon: MailClock},
  {kind: 'wait', label: 'Wait or date', hint: 'Look again on a day you choose', icon: CalendarClock},
  {kind: 'condition', label: 'Check a condition', hint: 'If this, do that. Otherwise something else', icon: GitBranch},
  {kind: 'tell', label: 'Tell me', hint: 'A note for you. The client gets nothing', icon: BellRing},
  {kind: 'review', label: 'Ask me to review', hint: 'You decide what happens next', icon: MessageCircleQuestionMark},
  {kind: 'stop', label: 'Stop', hint: 'End the plan here, or after a reply', icon: CircleStop},
];

function Choice({icon, label, hint, disabled = false, current = false, onClick}: {
  icon: IconType; label: string; hint: string; disabled?: boolean; current?: boolean; onClick: () => void;
}) {
  return <button type="button" className="step-choice" disabled={disabled} aria-current={current || undefined} onClick={onClick}>
    <span><Icon as={icon} size={19}/></span><span><strong>{label}</strong><small>{hint}</small></span><Icon as={ChevronRight} size={17}/>
  </button>;
}

/** What to put at a plus. Each choice already knows its day, and says why when there is no room. */
export function StepChooser({plan, place, onAdd, close}: {plan: Plan; place: number; onAdd: (kind: StepKind) => void; close: () => void}) {
  const options = KINDS.map(option => {
    const change = insertStep(plan, place, option.kind);
    return 'problem' in change ? {...option, problem: change.problem, day: undefined} : {...option, problem: '', day: change.plan.rule.steps[place]!.schedule};
  });
  const usual = options.find(({kind}) => kind === 'wait')!;
  const same = (day: Step['schedule'] | undefined) => day?.offset_days === usual.day?.offset_days;
  return <Dialog open size="sm" title="Add a step" onClose={close}
    {...(usual.day ? {description: `Runs ${lower(whenLabel(usual.day))} at ${usual.day.local_time}. You can change the day afterwards.`} : {})}>
    {options.every(({problem}) => problem) ? <p className="plan-stuck" role="alert">{usual.problem}</p>
      : <div className="step-choices">{options.map(({kind, label, hint, icon, problem, day}) =>
        <Choice key={kind} icon={icon} label={label} disabled={!!problem} hint={problem || (day && !same(day) ? `${hint}. Runs ${lower(whenLabel(day))}` : hint)} onClick={() => onAdd(kind)}/>)}</div>}
  </Dialog>;
}
const lower = (text: string) => text === 'Due today' ? 'on the due date' : text.replace(/^On /, 'on ');

const ANSWERS: ReadonlyArray<{action: Action; label: string; hint: string; icon: IconType}> = [
  {action: 'notify_owner', label: 'Tell me', hint: 'A note for you at the next step', icon: BellRing},
  {action: 'request_review', label: 'Ask me to review', hint: 'You decide what happens next', icon: MessageCircleQuestionMark},
  {action: 'stop', label: 'Stop', hint: 'End the plan for this invoice', icon: CircleStop},
];

/** The two answers end the reminders, so only a few things can follow them. */
export function EndChooser({plan, place, onAnswer, onThanks, close}: {
  plan: Plan; place: Exclude<AddPlace, number>; onAnswer: (action: Action | undefined) => void; onThanks: (on: boolean) => void; close: () => void;
}) {
  const answer = answerAction(plan.rule), thanks = plan.rule.policy?.acknowledge_payment === true;
  if (place === 'paid') return <Dialog open size="sm" title="After full payment" description="Reminders stop once an invoice is paid in full." onClose={close}>
    <div className="step-choices">{thanks ? <Choice icon={X} label="Remove the thank-you" hint="The client gets nothing after paying" onClick={() => onThanks(false)}/>
      : <Choice icon={HandHeart} label="Thank the client" hint="One short email when the payment is confirmed" onClick={() => onThanks(true)}/>}</div>
  </Dialog>;
  return <Dialog open size="sm" title="When a client answers" description="A reply, a dispute, a payment on its way or a receipt holds the reminders. What should happen then?" onClose={close}>
    <div className="step-choices">
      {ANSWERS.map(({action, ...choice}) => <Choice key={action} {...choice} current={answer === action} onClick={() => onAnswer(action)}/>)}
      {answer && <Choice icon={X} label="Only hold the reminders" hint="Nothing else happens" onClick={() => onAnswer(undefined)}/>}
    </div>
  </Dialog>;
}
