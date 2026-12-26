import {useState} from 'react';
import {Info} from 'lucide-react';
import {Dialog} from '../../components/ui/Dialog';
import {Icon} from '../../components/ui/primitives';
import {CHANNELS, channelLabel, type Channel} from './channels';
import {MessageText} from './MessageText';
import {answerAction, isQuietCheck, mainAction, ownClauses, saveStep, sends, type Plan} from './planModel';
import type {PlanCheck} from './forecast';
import {ANSWERED, labelFor, remainingChecks, runsLabel, type Step} from './ruleModel';
import {StepChecks} from './StepChecks';
import {StepMenu, type StepCommand} from './StepMenu';
import {StepTiming} from './StepTiming';
import type {Example} from './example';

export interface RuleStepProps {
  plan: Plan; index: number; editable: boolean; problems: readonly string[]; check: PlanCheck | undefined; example: Example;
  save: (plan: Plan, note: string | undefined, key: number | undefined) => void;
  command: (command: StepCommand, plan: Plan, key: number) => void; close: () => void; testUnpaid: (() => void) | undefined;
}

function ChannelField({value, check, onChange}: {value: Channel; check: PlanCheck | undefined; onChange: (value: Channel) => void}) {
  const ready = (channel: Channel) => check ? check.channels.some(c => c.channel === channel && c.ready) : channel === 'email';
  return <div className="form-stack">
    <label className="field"><span className="field-label">Send with</span><select value={value} onChange={event => onChange(CHANNELS.find(c => c.value === event.target.value)?.value ?? value)}>
      {CHANNELS.map(c => <option key={c.value} value={c.value}>{c.label}{ready(c.value) ? '' : ' · Not available yet'}</option>)}
    </select></label>
    {!ready(value) && <p className="step-hint"><Icon as={Info} size={17}/>Vayad can’t send with {channelLabel(value)} yet. You can plan and preview this step, but nothing is sent.</p>}
  </div>;
}

export function RuleStep({plan, index, editable, problems, check, example, save, command, close, testUnpaid}: RuleStepProps) {
  const original = plan.rule.steps[index]!, own = plan.keys[index]!;
  const [step, setStep] = useState(original);
  const [problem, setProblem] = useState('');
  const answer = answerAction(plan.rule);
  const changed = JSON.stringify(step) !== JSON.stringify(original);
  const clauses = ownClauses(step, answer), hidden = (step.clauses?.length ?? 0) - clauses.length;
  const patch = (next: Partial<Step>) => { setProblem(''); setStep({...step, ...next}); };
  // Email is what a step without a channel means. Leaving it out keeps saved plans and their approvals unchanged.
  const setChannel = (channel: Channel) => {
    const {channel: _, ...rest} = step;
    setProblem('');
    setStep(channel === 'email' ? rest : {...rest, channel});
  };
  const room = remainingChecks({...plan.rule, steps: plan.rule.steps.map((s, i) => i === index ? step : s)});
  const apply = (then: (next: Plan, note: string | undefined, key: number | undefined) => void) => {
    const change = saveStep(plan, index, {...step, name: step.name.trim()});
    if ('problem' in change) setProblem(change.problem);
    else then(change.plan, change.note, change.key);
  };
  const message = sends(step), action = mainAction(step, answer);
  const notes = problem ? [problem] : changed ? [] : problems;
  return <Dialog open size="md" title={original.name.trim() || 'Untitled step'} onClose={close}>
    <form className="form-stack" onSubmit={event => { event.preventDefault(); apply(save); }}>
      {!!notes.length && <div className="step-problem" role="alert">{notes.map(note => <p key={note}>{note}</p>)}</div>}
      <fieldset className="node-fields" disabled={!editable}>
        <div className="step-name">
          <label className="field"><span className="field-label">{message ? 'Reminder name' : 'Step name'}</span><input required maxLength={80} pattern=".*\S.*" value={step.name} onChange={event => patch({name: event.target.value})}/></label>
          {editable && <StepMenu name={original.name} first={index === 0} last={index === plan.rule.steps.length - 1}
            onCommand={value => value === 'remove' || !changed ? command(value, plan, own) : apply(next => command(value, next, own))}/>}
        </div>
        <section className="step-when" aria-label="When it runs">
          <StepTiming value={step.schedule} onChange={schedule => patch({schedule})}/>
          <p className="fine-print" aria-live="polite">{runsLabel(step.schedule, plan.rule.timezone)} Full payment stops reminders.</p>
        </section>
        {isQuietCheck(original) && <p className="step-hint"><Icon as={Info} size={17}/>This check sends nothing. It fills the day {original.profile_checkpoint} part of the client’s page.</p>}
        <StepChecks clauses={clauses} otherwise={step.otherwise} room={room}
          onChange={(own, otherwise) => patch({clauses: [...(hidden && answer ? [{when: ANSWERED, then: answer}] : []), ...own], otherwise})}/>
        {!!hidden && answer && <p className="fine-print">If the client answered: {labelFor(answer).toLowerCase()}. Change this under Needs review.</p>}
        {message && <ChannelField value={step.channel ?? 'email'} check={check} onChange={setChannel}/>}
      </fieldset>
      {message && <MessageText action={action} messages={check?.messages} example={example}/>}
      {testUnpaid && !changed && <button type="button" className="button secondary" onClick={testUnpaid}>Test unpaid path</button>}
      {editable && <div className="sheet-save">
        <p className="fine-print">This changes the plan only. Nothing is sent.</p>
        <div className="button-row stretch"><button type="button" className="button secondary" onClick={close}>Cancel</button>
          <button type="submit" className="button primary">Save changes</button></div>
      </div>}
    </form>
  </Dialog>;
}
