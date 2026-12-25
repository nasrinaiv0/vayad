import {Check} from 'lucide-react';
import {Dialog} from '../../components/ui/Dialog';
import {Icon} from '../../components/ui/primitives';
import {messageCount} from './planModel';
import type {RuleInput} from './ruleModel';
import type {Starter} from './starters';

/** The days as dots on one line, so four flows can be compared at a glance. */
function Days({rule}: {rule: RuleInput}) {
  return <span className="starter-days" aria-hidden="true">{rule.steps.map((step, i) =>
    <b key={i}>{step.schedule.offset_days > 0 ? '+' : step.schedule.offset_days < 0 ? '−' : ''}{Math.abs(step.schedule.offset_days)}</b>)}</span>;
}

export function StarterSheet({starters, current, choose, close}: {
  starters: readonly Starter[]; current: Starter['id'] | undefined; choose: (starter: Starter) => void; close: () => void;
}) {
  return <Dialog open size="md" title="Ready-made flows" description="Start from one and change anything. You can undo it. Days count from the due date." onClose={close}>
    <div className="starter-list">{starters.map(starter => <button key={starter.id} type="button" className="starter" aria-current={starter.id === current || undefined} onClick={() => choose(starter)}>
      <span><strong>{starter.label}</strong><small>{starter.hint}</small><Days rule={starter.rule}/></span>
      <span className="visually-hidden">{messageCount(starter.rule)} messages</span>
      {starter.id === current && <Icon as={Check} size={19}/>}
    </button>)}</div>
  </Dialog>;
}
