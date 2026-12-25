import {CheckSheet, OutcomeTest, RecordSheet, type RecordPage} from './OutcomeSheets';
import type {Membership} from './collection';
import type {Example} from './example';
import {PlanDetails} from './PlanDetails';
import {insertStep, setAnswerAction, type Change, type Plan} from './planModel';
import type {Working} from './planState';
import {ScopeSheet, type ScopeView} from './ScopeSheet';
import type {ChoiceSource} from './ScopePicker';
import {EndChooser, StepChooser} from './StepChooser';
import type {StepCommand} from './StepMenu';
import {StarterSheet} from './StarterSheet';
import {starterOf, withStarter, type Starter} from './starters';
import {RuleStep} from './RuleStep';
import type {useWorkflowPreview} from './WorkflowPreview';
import {planShape} from './mapShape';
import './planSheets.css';

/** A step is known by its number, not its place, so an undo behind an open sheet can't swap it. */
export type Sheet = {kind: 'scope'; view: ScopeView} | {kind: 'step'; key: number} | {kind: 'add'; place: number}
  | {kind: 'end'; place: 'paid' | 'answered'} | {kind: 'check'} | {kind: 'outcome'; path: 'paid' | 'review'}
  | {kind: 'record'; page: RecordPage} | {kind: 'details'} | {kind: 'starters'};

export interface SheetProps {
  sheet: Sheet; working: Working; starters: readonly Starter[]; editable: boolean; member: Membership | undefined; source: ChoiceSource;
  preview: ReturnType<typeof useWorkflowPreview>; traced: boolean; problems: ReadonlyMap<number, readonly string[]>; example: Example;
  save: (next: Working) => void; apply: (change: Change, text?: string) => void; command: (command: StepCommand, index: number, plan?: Plan) => void;
  test: (scenario: Parameters<ReturnType<typeof useWorkflowPreview>['selectScenario']>[0]) => void; close: () => void;
}

export function PlanSheets(props: SheetProps) {
  const {sheet, working, editable, member, source, preview, save, apply, test, close} = props;
  const {plan, scope, connection_id} = working, {rule} = plan;
  const setPolicy = (policy: Partial<NonNullable<typeof rule.policy>>) =>
    save({...working, plan: {...plan, rule: {...rule, policy: {...rule.policy!, ...policy}}}});
  switch (sheet.kind) {
    case 'scope': return <ScopeSheet view={sheet.view} scope={scope} source={source} editable={editable} close={close} save={next => save({...working, scope: next})}/>;
    case 'step': return <OneStep {...props} index={plan.keys.indexOf(sheet.key)}/>;
    case 'add': return <StepChooser plan={plan} place={sheet.place} close={close} onAdd={kind => apply(insertStep(plan, sheet.place, kind))}/>;
    case 'end': return <EndChooser plan={plan} place={sheet.place} close={close} onAnswer={action => apply(setAnswerAction(plan, action))}
      onThanks={on => setPolicy({acknowledge_payment: on})}/>;
    case 'check': return <CheckSheet rule={rule} editable={editable} save={setPolicy} close={close}/>;
    case 'outcome': return <OutcomeTest path={sheet.path} scenario={preview.test.value} close={close} apply={test}/>;
    case 'record': return <RecordSheet page={sheet.page} member={member} options={source.options} source={source} close={close}/>;
    case 'details': return <PlanDetails rule={rule} connection_id={connection_id} source={source} editable={editable} close={close}
      save={next => save({...working, connection_id: next.connection_id, plan: {...plan, rule: next.rule}})}/>;
    case 'starters': return <StarterSheet starters={props.starters} current={starterOf(rule, props.starters)?.id} close={close}
      choose={starter => apply({plan: {rule: withStarter(rule, starter, props.starters), keys: freshKeys(plan, starter.rule.steps.length)}}, `Changed to ${starter.label}.`)}/>;
  }
}

/** New numbers, so the map brings the new steps in instead of stretching the old ones into them. */
function freshKeys({keys}: Plan, count: number): number[] {
  const first = Math.max(0, ...keys) + 1;
  return Array.from({length: count}, (_, i) => first + i);
}

function OneStep({index, working: {plan}, editable, problems, preview, example, traced, apply, command, test, close}: SheetProps & {index: number}) {
  if (index < 0) return null;
  const isDue = index === planShape(plan.rule, plan.keys).due.index;
  return <RuleStep plan={plan} index={index} editable={editable} problems={problems.get(index) ?? []} check={preview.forecast?.check ?? undefined} example={example}
    save={(next, note, key) => apply({plan: next, ...(key === undefined ? {} : {key}), ...(note ? {note} : {})})}
    command={(value, next, key) => command(value, next.keys.indexOf(key), next)} close={close}
    testUnpaid={isDue && (traced || preview.test.value !== 'unpaid') ? () => test('unpaid') : undefined}/>;
}
