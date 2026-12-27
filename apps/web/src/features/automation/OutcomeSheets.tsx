import {useState} from 'react';
import {Dialog} from '../../components/ui/Dialog';
import {Toggle} from '../../components/ui/primitives';
import type {Membership, Options, Rule} from './collection';
import type {Policy} from './PlanDetails';
import {MoreChoices, type ChoiceSource} from './ScopePicker';
import {ClientHistory} from './WorkspaceControls';
import {SCENARIOS, type Scenario} from './WorkflowPreview';

// Only the preview scenario changes here. A simulated payment cannot change
// an invoice's ledger, and a reply must never be treated as a payment.
export function OutcomeTest({path, scenario, close, apply}: {path: 'paid' | 'review'; scenario: Scenario; close: () => void; apply: (scenario: Scenario) => void}) {
  const review = SCENARIOS.filter(s => !['unpaid', 'paid', 'partial'].includes(s.value));
  const [selected, select] = useState<Scenario>(path === 'paid' ? 'paid' : review.some(s => s.value === scenario) ? scenario : 'reply');
  return <Dialog open title={path === 'paid' ? 'Paid in full' : 'Needs review'} onClose={close} size="sm">
    <div className="form-stack">
      {path === 'paid' ? <p>Verified payment clears the balance and stops collection reminders. A partial payment leaves the remaining amount due.</p> : <>
        <label className="field"><span className="field-label">Reason for review</span>
          <select value={selected} onChange={event => select(review.find(s => s.value === event.target.value)?.value ?? 'reply')}>
            {review.map(s => <option value={s.value} key={s.value}>{s.label}</option>)}
          </select>
        </label>
        <p>Hold reminders while you review this invoice. A reply or receipt alone cannot mark it paid.</p>
      </>}
      <p className="fine-print">Preview only. This won’t change invoices or send messages.</p>
      <div className="button-row stretch">
        <button type="button" className="button secondary" onClick={close}>Cancel</button>
        <button type="button" className="button primary" onClick={() => apply(selected)}>Test this path</button>
      </div>
    </div>
  </Dialog>;
}

/** The checks the service always makes, and the one number that belongs to them. */
export function CheckSheet({rule, editable, save, close}: {rule: Rule; editable: boolean; save: (policy: Partial<Policy>) => void; close: () => void}) {
  const [limit, setLimit] = useState(rule.policy?.max_sends ?? 5);
  return <Dialog open size="md" title="Check payment & replies" onClose={close}>
    <form className="form-stack" onSubmit={event => { event.preventDefault(); save({max_sends: limit}); }}>
      <fieldset className="node-fields" disabled={!editable}>
        <p>Verified full payment ends collection. A recorded reply, dispute or pending proof needs review. A payment claim alone cannot settle an invoice. Partial payments reduce the outstanding amount.</p>
        <label className="field"><span className="field-label">Maximum sends, including courtesy</span><input type="number" min={1} max={10} required value={limit} onChange={event => setLimit(Number(event.target.value))}/></label>
        <p className="fine-print">The service makes these checks before every message. Tap a step to add checks of your own.</p>
      </fieldset>
      {editable && <><p className="fine-print">This changes the plan only. Nothing is sent.</p>
        <div className="button-row stretch"><button type="button" className="button secondary" onClick={close}>Cancel</button>
          <button type="submit" className="button primary">Save changes</button></div></>}
    </form>
  </Dialog>;
}

export type RecordPage = 'finish' | 'day-7' | 'day-30' | 'sms';
const TITLES: Readonly<Record<RecordPage, string>> = {finish: 'Finish or review', 'day-7': 'Day 7 profile', 'day-30': 'Day 30 profile', sms: 'No response after three attempts?'};

/** What is on record after the reminders. Nothing here can be changed. */
export function RecordSheet({page, member, options, source, close}: {page: RecordPage; member: Membership | undefined; options: Options; source: ChoiceSource; close: () => void}) {
  const day = page === 'day-7' ? 7 : page === 'day-30' ? 30 : undefined;
  return <Dialog open size="md" title={TITLES[page]} onClose={close}><div className="form-stack">
    {day && (member ? <><ClientHistory member={member} clients={options.clients} day={day}/><MoreChoices kind="clients" source={source}/></>
      : <p>Sign in to a business workspace to see day {day} records. A missing reply does not confirm email delivery.</p>)}
    {page === 'finish' && <p>Verified settlement closes the balance. A reply goes to review while an amount remains unpaid. Delivery, payments and collection history stay separate.</p>}
    {page === 'sms' && <><p>The courtesy message is excluded. Attempts fall on the due date, day 7 and day 30. Owner SMS requires a verified phone, confirmed policy and an approved provider.</p>
      <Toggle label="Notify by SMS" checked={false} disabled onChange={() => undefined}/></>}
  </div></Dialog>;
}
