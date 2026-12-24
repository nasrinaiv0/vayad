import {useRef, useState, type FormEvent} from 'react';
import {Dialog} from '../../components/ui/Dialog';
import {contactsKey, useDraft} from '../../lib/draft';
import {assertPersonalSession} from '../../lib/personalRecords';
import {workspace} from '../../utils/supabase/client';
import {localContacts, type Contact} from './contacts';

const TIMEOUT_MS = 15_000;
type Busy = 'save' | 'delete' | null;
type Props = {owner: string; paid: boolean; contact: Contact; onClose: () => void; onSaved: () => void; onDeleted?: () => void};

/** Adds, edits or deletes one contact. Free contacts stay on this device; Premium contacts are in the cloud. */
export function ContactDialog({owner, paid, contact, onClose, onSaved, onDeleted = onSaved}: Props) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<Busy>(null);
  const [confirming, setConfirming] = useState(false);
  const lock = useRef(false);
  const {assertDeviceSession} = useDraft();
  const existing = contact.name !== '';

  async function run(kind: Exclude<Busy, null>, failure: string, action: () => Promise<void>, done = onSaved) {
    if (lock.current) return;
    lock.current = true;
    setBusy(kind);
    setError('');
    try {
      await action();
      done();
    } catch {
      setError(failure);
    } finally {
      lock.current = false;
      setBusy(null);
    }
  }

  function storeLocally(replacement: Contact | null) {
    const others = localContacts(owner).filter(entry => entry.id !== contact.id);
    assertDeviceSession();
    localStorage.setItem(contactsKey(owner), JSON.stringify(replacement ? [...others, replacement] : others));
  }

  async function cloud() {
    if (!workspace) throw new Error('Client storage unavailable');
    const signal = AbortSignal.timeout(TIMEOUT_MS);
    const token = await assertPersonalSession(owner, signal);
    return {table: workspace.from('workspace_clients'), signal, authorization: 'Bearer ' + token};
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (confirming) return;
    const fields = new FormData(event.currentTarget);
    const name = String(fields.get('name') ?? '').trim();
    const email = String(fields.get('email') ?? '').trim();
    if (!name) { setError('Enter a client name.'); return; }
    void run('save', 'Could not save this client. Your entries are still here.', async () => {
      if (!paid) { storeLocally({id: contact.id, name, email}); return; }
      const {table, signal, authorization} = await cloud();
      const query = existing ? table.update({name, email}).eq('id', contact.id) : table.insert({id: contact.id, name, email});
      const {error: refused} = await query.select('id').setHeader('Authorization', authorization).abortSignal(signal).single();
      if (refused) throw refused;
    });
  }

  function remove() {
    void run('delete', 'Could not delete this client. Try again, or ask for deletion in Settings, Privacy & security.', async () => {
      if (!paid) { storeLocally(null); return; }
      const {table, signal, authorization} = await cloud();
      // Ask for the deleted row back: a row the account cannot delete returns nothing, which is not success.
      const {error: refused} = await table.delete().eq('id', contact.id).is('workspace_id', null)
        .select('id').setHeader('Authorization', authorization).abortSignal(signal).single();
      if (refused) throw refused;
    }, onDeleted);
  }

  return <Dialog open onClose={onClose} title={existing ? 'Client settings' : 'Add client'} busy={busy !== null} size="sm">
    <form onSubmit={save} className="form-stack">
      <label className="field"><span className="field-label">Client name</span><input name="name" defaultValue={contact.name} required maxLength={120} autoComplete="organization" readOnly={confirming}/></label>
      <label className="field"><span className="field-label">Email address (optional)</span><input name="email" type="email" defaultValue={contact.email} maxLength={254} autoComplete="email" readOnly={confirming}/></label>
      {error && <p role="alert" className="inline-error">{error}</p>}
      {confirming ? <>
        <p id="delete-client-note" className="fine-print">Delete this client? Your drafts keep the name. You can’t undo this.</p>
        <div className="button-row stretch">
          <button type="button" className="button secondary" autoFocus disabled={busy !== null} onClick={() => { setConfirming(false); setError(''); }}>Keep client</button>
          <button type="button" className="button danger" aria-describedby="delete-client-note" disabled={busy !== null} onClick={remove}>{busy === 'delete' ? 'Deleting…' : 'Delete client'}</button>
        </div>
      </> : <>
        <button className="button primary block" disabled={busy !== null}>{busy === 'save' ? 'Saving…' : 'Save client'}</button>
        {existing && <button type="button" className="button ghost block" disabled={busy !== null} onClick={() => setConfirming(true)}>Delete client</button>}
      </>}
    </form>
  </Dialog>;
}
