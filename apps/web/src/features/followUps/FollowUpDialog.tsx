import {useState} from 'react';
import {Dialog} from '../../components/ui/Dialog';
import {formatDate} from '../../lib/format';
import {mailboxError} from '../mailboxes/mailboxApi';
import {changeFollowUp, summary, type Action, type FollowUp, type FollowUps} from './followUps';

const day = (value: string | null) => value ? formatDate(value.slice(0, 10)) : null;

/** One follow-up: what happened, and the one thing to do next. Removing asks first. */
export function FollowUpDialog({owner, item, onClose, onChanged}: {owner: string; item: FollowUp; onClose: () => void; onChanged: (data: FollowUps) => void}) {
  const [removing, setRemoving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function act(action: Action) {
    setBusy(true);
    setError('');
    try { onChanged(await changeFollowUp(owner, item.id, action)); }
    catch (caught) { setError(mailboxError(caught)); setBusy(false); }
  }
  const problem = error && <p className="mail-error" role="alert">{error}</p>;
  if (removing) return <Dialog open size="sm" busy={busy} onClose={onClose} title="Remove this follow-up?"
    description={`Vayad stops reminding ${item.client} and closes their “Choose when to pay” page.`}>
    {problem}
    <div className="button-row stretch">
      <button type="button" className="button secondary" data-autofocus disabled={busy} onClick={() => setRemoving(false)}>Keep</button>
      <button type="button" className="button danger" disabled={busy} onClick={() => void act('remove')}>{busy ? 'Removing…' : 'Remove'}</button>
    </div>
  </Dialog>;
  const facts = [['Client', item.client], ['From', item.mailbox], ['Amount', item.amount], ['Due', day(item.due_date)], ['Next reminder', item.status === 'active' ? day(item.next_on) : null],
    ['Last sent', day(item.last_sent_on)], ['Asked for more time', day(item.more_time_at)], ['Chose to pay', day(item.pay_on)], ['Last checked', day(item.checked_at)]] as const;
  return <Dialog open size="sm" busy={busy} onClose={onClose} title={item.label} description={summary(item).text + '.'}>
    <dl className="facts mail-facts">{facts.map(([label, value]) => value && <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    {problem}
    <div className="button-row stretch">
      <button type="button" className="button secondary" disabled={busy} onClick={() => setRemoving(true)}>Remove</button>
      {item.status === 'active' && <button type="button" className="button primary" data-autofocus disabled={busy} onClick={() => void act('pause')}>Pause</button>}
      {item.status === 'paused' && <button type="button" className="button primary" data-autofocus disabled={busy} onClick={() => void act('continue')}>Continue</button>}
    </div>
    {item.status === 'paused' && item.reason !== 'person' && <p className="fine-print">{item.reason === 'stop'
      ? 'They don’t want reminders. Continue only if they told you they changed their mind.' : 'Read their email first. Continuing ignores everything they sent until now.'}</p>}
  </Dialog>;
}
