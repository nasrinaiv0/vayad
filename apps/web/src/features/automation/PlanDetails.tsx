import {useState} from 'react';
import {Dialog} from '../../components/ui/Dialog';
import {Toggle} from '../../components/ui/primitives';
import type {Rule} from './collection';
import {MoreChoices, type ChoiceSource} from './ScopePicker';
import {ZONES} from './zones';

export type Policy = NonNullable<Rule['policy']>;
interface Details { rule: Rule; connection_id: string | null }

function NumberField({label, value, min, max, onChange}: {label: string; value: number; min: number; max: number; onChange: (value: number) => void}) {
  const [text, setText] = useState(String(value));
  return <label className="field"><span className="field-label">{label}</span><input type="number" inputMode="numeric" required min={min} max={max} value={text} onChange={event => {
    setText(event.target.value);
    if (event.target.value && event.target.validity.valid) onChange(event.target.valueAsNumber);
  }}/></label>;
}

/** Everything about the plan that isn't one step: its name, its clock, its limits and who sends it. */
export function PlanDetails({rule: initial, connection_id, source, editable, save, close}: Details & {
  source: ChoiceSource; editable: boolean; save: (details: Details) => void; close: () => void;
}) {
  const [value, setValue] = useState<Details>({rule: initial, connection_id});
  const {rule} = value, policy = rule.policy!, {connections} = source.options;
  const setRule = (patch: Partial<Rule>) => setValue({...value, rule: {...rule, ...patch}});
  const setPolicy = (patch: Partial<Policy>) => setRule({policy: {...policy, ...patch}});
  const toggles = [
    {label: 'Business days only', on: policy.business_days_only ?? false, set: (on: boolean) => setPolicy({business_days_only: on})},
    {label: 'Quiet hours 21:00–08:00', on: !!policy.quiet_hours, set: (on: boolean) => setPolicy({quiet_hours: on ? {start: '21:00', end: '08:00'} : null})},
    {label: 'Include my business email', on: policy.include_owner_email ?? true, set: (on: boolean) => setPolicy({include_owner_email: on})},
    {label: 'Include my business phone', on: policy.include_owner_phone ?? false, set: (on: boolean) => setPolicy({include_owner_phone: on})},
    {label: 'Include secure payment link and QR', on: policy.include_payment_link ?? true, set: (on: boolean) => setPolicy({include_payment_link: on})},
    {label: 'Thank the client when paid', on: policy.acknowledge_payment ?? false, set: (on: boolean) => setPolicy({acknowledge_payment: on})},
  ];
  return <Dialog open size="md" title="Plan details" onClose={close}>
    <form className="form-stack" onSubmit={event => { event.preventDefault(); save({...value, rule: {...rule, name: rule.name.trim()}}); }}>
      <fieldset className="node-fields" disabled={!editable}>
        <label className="field"><span className="field-label">Plan name</span><input required maxLength={80} pattern=".*\S.*" value={rule.name} onChange={event => setRule({name: event.target.value})}/></label>
        <label className="field"><span className="field-label">Time zone</span><select value={rule.timezone} onChange={event => setRule({timezone: event.target.value})}>
          {Array.from(new Set([...ZONES, rule.timezone])).map(zone => <option key={zone}>{zone}</option>)}</select></label>
        <div className="plan-numbers">
          <NumberField label="Maximum messages" min={1} max={10} value={policy.max_sends ?? 5} onChange={max_sends => setPolicy({max_sends})}/>
          <NumberField label="Hours between steps" min={20} max={336} value={policy.min_spacing_hours ?? 20} onChange={min_spacing_hours => setPolicy({min_spacing_hours})}/>
          <NumberField label="Hours to catch up a missed step" min={0} max={72} value={policy.missed_run_grace_hours ?? 6} onChange={missed_run_grace_hours => setPolicy({missed_run_grace_hours})}/>
        </div>
        <ul className="toggle-list">{toggles.map(({label, on, set}) => <li key={label}><span>{label}</span><Toggle label={label} checked={on} onChange={set}/></li>)}</ul>
        {(!!connections.length || !!value.connection_id) && <label className="field"><span className="field-label">Test sender for this plan</span><select value={value.connection_id ?? ''}
          onChange={event => setValue({...value, connection_id: event.target.value || null})}>
          {value.connection_id && !connections.some(c => c.id === value.connection_id) && <option value={value.connection_id} disabled>Unavailable sender</option>}
          <option value="">No connected sender</option>{connections.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select></label>}
        <MoreChoices kind="connections" source={source}/>
      </fieldset>
      {editable && <div className="sheet-save"><p className="fine-print">This changes the plan only. Nothing is sent.</p>
        <div className="button-row stretch"><button type="button" className="button secondary" onClick={close}>Cancel</button>
          <button type="submit" className="button primary">Save changes</button></div></div>}
    </form>
  </Dialog>;
}
