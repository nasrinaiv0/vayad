import {useId, useRef, useState, type FormEvent} from 'react';
import {flushSync} from 'react-dom';
import {Dialog} from '../../components/ui/Dialog';
import {useDraft} from '../../lib/draft';
import {usePreferences} from '../../lib/preferences';
import {addCard, changeCard, deleteCard} from './clientCards';
import {cardOf, type Contact} from './contacts';
import {readWays, WaysFields, waysEntry, type WaysProblem} from './WaysFields';

const TIMEOUT_MS = 15_000;
type Busy = 'save' | 'delete' | null;
type Props = {owner: string; paid: boolean; contact: Contact; onClose: () => void; onSaved: () => void; onDeleted?: () => void;
  /** False when the ways to reach this client couldn't be read. They stay as they are then, and only the name and email address can be changed. */
  waysKnown?: boolean;
  /** A client that isn't saved yet, although the name is already known. */
  isNew?: boolean};

/** Adds, edits or deletes one contact. Free contacts stay on this device; Premium contacts are in the cloud. */
export function ContactDialog({owner, paid, contact, waysKnown = true, isNew = contact.name === '', onClose, onSaved, onDeleted = onSaved}: Props) {
  const form = useId();
  const [{country}] = usePreferences();
  const [ways, setWays] = useState(() => waysEntry(cardOf(contact), country));
  const [problem, setProblem] = useState<WaysProblem | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<Busy>(null);
  const [confirming, setConfirming] = useState(false);
  const lock = useRef(false);
  const {assertDeviceSession} = useDraft();
  const existing = !isNew;
  const store = {owner, paid, assertDeviceSession};

  async function run(kind: Exclude<Busy, null>, failure: string, action: (signal: AbortSignal) => Promise<void>, done = onSaved) {
    if (lock.current) return;
    lock.current = true;
    setBusy(kind);
    setError('');
    try {
      await action(AbortSignal.timeout(TIMEOUT_MS));
      done();
    } catch {
      setError(failure);
    } finally {
      lock.current = false;
      setBusy(null);
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (confirming) return;
    const sent = event.currentTarget, fields = new FormData(sent);
    const name = String(fields.get('name') ?? '').trim();
    const email = String(fields.get('email') ?? '').trim();
    const read = readWays(ways);
    // On a small screen the wrong field can be out of sight, so it comes up with its message.
    flushSync(() => setProblem('problem' in read ? read.problem : null));
    sent.querySelector<HTMLElement>('[aria-invalid=true]')?.focus();
    if (!name) { setError('Enter a client name.'); return; }
    if ('problem' in read) { setError(''); return; }
    void run('save', 'Could not save this client. Your entries are still here.', signal => {
      const card = {name, email, ...read.ways};
      return existing ? changeCard(store, contact.id, waysKnown ? card : {name, email}, signal) : addCard(store, {id: contact.id, ...card}, signal);
    });
  }
  const remove = () => void run('delete', 'Could not delete this client. Try again, or ask for deletion in Settings, Privacy & security.',
    signal => deleteCard(store, contact.id, signal), onDeleted);

  return <Dialog open onClose={onClose} title={existing ? 'Client settings' : 'Add client'} busy={busy !== null} size="sm"
    footer={confirming ? undefined : <button type="submit" form={form} className="button primary block" disabled={busy !== null}>{busy === 'save' ? 'Saving…' : 'Save client'}</button>}>
    <form id={form} onSubmit={save} className="form-stack">
      <label className="field"><span className="field-label">Client name</span><input name="name" data-autofocus={existing ? undefined : true} defaultValue={contact.name} required maxLength={120} autoComplete="organization" readOnly={confirming}/></label>
      <label className="field"><span className="field-label">Email address (optional)</span><input name="email" type="email" defaultValue={contact.email} maxLength={254} autoComplete="email" readOnly={confirming}/></label>
      {waysKnown ? <WaysFields value={ways} problem={problem} readOnly={confirming} onChange={next => { setWays(next); setProblem(null); }}/>
        : <p className="field-hint">The phone number and other ways couldn’t be loaded. They stay as they are.</p>}
      {error && <p role="alert" className="inline-error">{error}</p>}
      {confirming ? <>
        <p id="delete-client-note" className="fine-print">Delete this client? Your invoices keep the name. You can’t undo this.</p>
        <div className="button-row stretch">
          <button type="button" className="button secondary" autoFocus disabled={busy !== null} onClick={() => { setConfirming(false); setError(''); }}>Keep client</button>
          <button type="button" className="button danger" aria-describedby="delete-client-note" disabled={busy !== null} onClick={remove}>{busy === 'delete' ? 'Deleting…' : 'Delete client'}</button>
        </div>
      </> : existing && <button type="button" className="button ghost block" disabled={busy !== null} onClick={() => setConfirming(true)}>Delete client</button>}
    </form>
  </Dialog>;
}
