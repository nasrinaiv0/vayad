import {useState} from 'react';
import {toAnchor, type Step} from './ruleModel';

type Schedule = Step['schedule'];

/** When a step runs, read as one sentence: 7 days, after, the due date, at 09:00. An own reminder has a day only. */
export function StepTiming({value, onChange, dayOnly = false}: {value: Schedule; onChange: (value: Schedule) => void; dayOnly?: boolean}) {
  // An empty field is a moment between two numbers. It must not turn "before" into "after".
  const [empty, setEmpty] = useState(false);
  const days = Math.abs(value.offset_days);
  const direction = value.offset_days < 0 ? 'before' : value.offset_days > 0 ? 'after' : 'on';
  const move = (count: number, to = direction) => onChange({...value, offset_days: to === 'on' ? 0 : to === 'before' ? -Math.min(60, count) : Math.min(120, count)});
  return <div className="step-timing">
    <label className="field"><span className="field-label">Days</span><input type="number" inputMode="numeric" min={0} max={direction === 'before' ? 60 : 120} value={empty ? '' : days}
      onBlur={() => setEmpty(false)} onChange={event => {
        const {value: text, valueAsNumber} = event.currentTarget;
        setEmpty(!text);
        if (text) move(Math.max(0, Math.trunc(valueAsNumber)), direction === 'on' ? 'after' : direction);
      }}/></label>
    <label className="field"><span className="field-label">Before or after</span><select value={direction} onChange={event => {
      const to = event.target.value;
      move(days || 1, to === 'before' || to === 'after' ? to : 'on');
    }}><option value="before">Before</option><option value="on">On the day</option><option value="after">After</option></select></label>
    {!dayOnly && <><label className="field"><span className="field-label">Which date</span><select value={value.anchor} onChange={event => onChange({...value, anchor: toAnchor(event.target.value, value.anchor)})}>
      <option value="due_date">Due date</option><option value="issue_date">Issue date</option><option value="approval">Approval</option></select></label>
    <label className="field"><span className="field-label">Local time</span><input required type="time" value={value.local_time}
      onChange={event => { if (event.target.value) onChange({...value, local_time: event.target.value}); }}/></label></>}
  </div>;
}
