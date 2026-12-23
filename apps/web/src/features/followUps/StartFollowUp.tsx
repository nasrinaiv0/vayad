import {useState} from 'react';
import {Dialog} from '../../components/ui/Dialog';
import {PanelSkeleton} from '../../components/ui/Skeletons';
import {EmptyState, SwitchRow} from '../../components/ui/primitives';
import {formatDate} from '../../lib/format';
import {localToday} from '../clients/profile/clientProfile';
import {mailboxError, useMailboxes, usesSignIn, type Mailbox} from '../mailboxes/mailboxApi';
import {AcceptReading} from './AcceptReading';
import {canFollowUp, defaultWording, REMINDER_NAME, reminderDays, startFollowUp, useFollowUps, WORDING_NAME,
  type FollowUps, type NewFollowUp, type ReminderKind, type Wording} from './followUps';
import './followUps.css';

const KINDS: readonly ReminderKind[] = ['before', 'due', 'after'];
const MAX_TEXT = 500;

/** Straight after an email went out: approve the days and every text, then Vayad does the rest. */
export function StartFollowUp({owner, email, clientName, onClose}: {owner: string; email: NewFollowUp['email']; clientName: string; onClose: () => void}) {
  const follow = useFollowUps(owner), boxes = useMailboxes(owner);
  const [accepting, setAccepting] = useState(false);
  const failed = [follow.state, boxes.state].find(state => state.status === 'error');
  if (follow.state.status !== 'ready' || boxes.state.status !== 'ready') return <Dialog open size="sm" title="Follow up" onClose={onClose}>
    {failed?.status === 'error' ? <p className="mail-error" role="alert">{failed.message} <button type="button" className="link-button" onClick={() => { follow.reload(); boxes.reload(); }}>Try again</button></p>
      : <PanelSkeleton label="Loading" rows={3}/>}</Dialog>;
  const data = follow.state.data;
  const box = boxes.state.data.items.find(item => item.id === email.mailbox_id);
  if (box && canFollowUp(box, data)) return <Plan owner={owner} data={data} box={box} email={email} clientName={clientName} onClose={onClose}/>;
  if (box && accepting) return <AcceptReading owner={owner} provider={box.provider} box={box} version={data.version} onClose={() => setAccepting(false)}
    onAccepted={() => { setAccepting(false); boxes.reload(); }}/>;
  // Google and Microsoft need their own page, which leaves this email behind. Say so before it happens.
  const leaves = !box || usesSignIn(box.provider);
  return <Dialog open size="sm" title="Follow up" onClose={onClose}
    footer={<button type="button" className="button primary block" data-autofocus onClick={leaves ? onClose : () => setAccepting(true)}>{leaves ? 'Done' : 'Turn on follow-ups'}</button>}>
    <EmptyState small title="Turn on follow-ups first">{leaves ? 'Open Automation and turn on follow-ups for this mailbox. They work from the next email you send.'
      : `Vayad needs your OK before it reads this client’s emails in ${box.address}.`}</EmptyState>
  </Dialog>;
}

function Plan({owner, data, box, email, clientName, onClose}: {
  owner: string; data: FollowUps; box: Mailbox; email: NewFollowUp['email']; clientName: string; onClose: () => void;
}) {
  const due = email.draft.invoice.due_date ?? '';
  const [days] = useState(() => reminderDays(due, localToday()));
  const planned = KINDS.flatMap(kind => days[kind] ? [{kind, on: days[kind]}] : []);
  const [off, setOff] = useState<ReadonlySet<ReminderKind>>(new Set());
  const [texts, setTexts] = useState<Wording>(() => defaultWording(clientName));
  const [state, setState] = useState<'editing' | 'busy' | 'done'>('editing');
  const [error, setError] = useState('');
  const chosen = planned.filter(reminder => !off.has(reminder.kind));
  const shown: (keyof Wording)[] = [...chosen.map(reminder => reminder.kind), 'weekly', 'chosen'];
  const blank = shown.some(key => !texts[key].trim());

  async function start() {
    setState('busy');
    setError('');
    try {
      await startFollowUp(owner, {email, plan: {time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        reminders: chosen.map(({kind, on}) => ({kind, on, text: texts[kind].trim()})), weekly: texts.weekly.trim(), chosen: texts.chosen.trim()}});
      setState('done');
    } catch (caught) { setError(mailboxError(caught)); setState('editing'); }
  }

  if (state === 'done') return <Dialog open size="sm" title="Follow-up is on" onClose={onClose}
    footer={<button type="button" className="button primary block" data-autofocus onClick={onClose}>Done</button>}>
    <EmptyState small art="happy" live title={chosen[0] ? `First reminder ${formatDate(chosen[0].on)}` : 'Ready'}>
      {data.paused ? 'Follow-ups are paused in Automation, so nothing goes out until you turn them on.' : 'Pause it any time in Automation. Turn it off when you’re paid.'}</EmptyState>
  </Dialog>;

  return <Dialog open size="sm" title="Follow up" busy={state === 'busy'} onClose={onClose} description={`Reminders to ${email.to} from ${box.address}, between 9:00 and 17:00.`}
    footer={<>{error && <p role="alert" className="inline-error">{error}</p>}
      <button type="button" className="button primary block" disabled={state === 'busy' || chosen.length === 0 || blank} onClick={() => void start()}>
        {state === 'busy' ? 'Starting…' : 'Start follow-up'}</button></>}>
    <div className="follow-up-plan">
      {planned.map(({kind, on}) => <SwitchRow key={kind} label={`${REMINDER_NAME[kind]}, ${formatDate(on)}`} checked={!off.has(kind)} disabled={state === 'busy'}
        onChange={value => setOff(current => { const next = new Set(current); if (value) next.delete(kind); else next.add(kind); return next; })}>
        <strong>{REMINDER_NAME[kind]}</strong><small>{formatDate(on)}</small></SwitchRow>)}
    </div>
    <details className="follow-up-texts"><summary>Read and change the messages</summary>
      <div className="form-stack">{shown.map(key => <label key={key} className="field"><span className="field-label">{WORDING_NAME[key]}</span>
        <textarea rows={5} maxLength={MAX_TEXT} value={texts[key]} readOnly={state === 'busy'} aria-invalid={!texts[key].trim()} onChange={event => setTexts(current => ({...current, [key]: event.target.value}))}/></label>)}</div>
    </details>
    {blank && <p role="alert" className="field-error">Every message needs some text.</p>}
    <p className="fine-print">Vayad reads this client’s new emails first. It pauses if they paid, ask or disagree, and waits 7 days if they need more time.</p>
  </Dialog>;
}
