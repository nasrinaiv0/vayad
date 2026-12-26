import {useId, useState} from 'react';
import {Dialog} from '../../../components/ui/Dialog';
import {SwitchRow} from '../../../components/ui/primitives';
import {CHANNELS, type Channel} from '../channels';
import {saveReminder, type Change, type Plan} from '../planModel';
import {StepMenu, type StepCommand} from '../StepMenu';
import {StepProblem} from '../StepProblem';
import {StepTiming} from '../StepTiming';
import {withApp} from './ownFlows';
import {LONGEST_STEP, remindersOf, usualWords} from './ownPlan';

/** Signs without a shape, which a pasted text can bring along. The service refuses them. */
const HIDDEN = /[\u0000-\u0008\u000b-\u001f\u007f]/g;

/** One reminder of a person's own plan: its day, its app and what it says. */
export function OwnStep({plan, index, emailNote, save, command, close}: {
  plan: Plan; index: number; emailNote: string; save: (change: Change) => void; command: (command: StepCommand, index: number) => void; close: () => void;
}) {
  const step = plan.rule.steps[index]!, reminder = remindersOf(plan)[index]!;
  const [schedule, setSchedule] = useState(step.schedule);
  const [app, setApp] = useState<Channel>(reminder.app);
  // Until the person writes something, the words follow the day.
  const [written, setWritten] = useState(plan.words?.[reminder.key]);
  const [everywhere, setEverywhere] = useState(false);
  const [problem, setProblem] = useState('');
  const id = useId();
  const others = remindersOf(plan).some((other, i) => i !== index && other.app !== app);
  const words = written ?? usualWords(schedule.offset_days);
  const submit = () => {
    const text = words.replace(HIDDEN, '').trim();
    if (!text) return setProblem('Write something in the message.');
    const {channel: _, ...rest} = step;
    const change = saveReminder(others && everywhere ? withApp(plan, app) : plan, index, {...rest, schedule, ...(app === 'email' ? {} : {channel: app})}, text === usualWords(schedule.offset_days) ? undefined : text);
    if ('problem' in change) setProblem(change.problem);
    else save(change);
  };
  return <Dialog open size="sm" title={step.name} onClose={close}>
    <form className="form-stack" onSubmit={event => { event.preventDefault(); submit(); }}>
      {problem && <StepProblem notes={[problem]}/>}
      <div className="own-when">
        <StepTiming dayOnly value={schedule} onChange={next => { setProblem(''); setSchedule(next); }}/>
        <StepMenu name={step.name} first={index === 0} last={index === plan.rule.steps.length - 1} onCommand={value => command(value, index)}/>
      </div>
      <div><label className="field"><span className="field-label">App</span><select value={app} aria-describedby={app === 'email' && emailNote ? id + 'note' : undefined}
        onChange={event => setApp(CHANNELS.find(({value}) => value === event.target.value)?.value ?? app)}>
        {CHANNELS.map(({value, label}) => <option key={value} value={value}>{label}</option>)}</select></label>
        {app === 'email' && emailNote && <p id={id + 'note'} className="field-hint">{emailNote}</p>}
        {others && <SwitchRow label="Use this app for every message" checked={everywhere} onChange={setEverywhere}/>}</div>
      <label className="field"><span className="field-label">Message</span><textarea rows={4} maxLength={LONGEST_STEP} dir="auto" value={words} onChange={event => { setProblem(''); setWritten(event.target.value); }}/></label>
      <p className="fine-print">Vayad starts with the client’s name, and adds the amount, the due date and how to pay.</p>
      <div className="sheet-save"><div className="button-row stretch"><button type="button" className="button secondary" onClick={close}>Cancel</button>
        <button type="submit" className="button primary">Save changes</button></div></div>
    </form>
  </Dialog>;
}
