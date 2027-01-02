import {useState} from 'react';
import {Dialog} from '../../components/ui/Dialog';
import {readChats} from '../../lib/chatStore';
import {useDraft} from '../../lib/draft';
import {hasUnsaved} from '../../lib/unsaved';
import {useSubscription} from '../../lib/entitlement';
import {localContacts} from '../clients/contacts';
import {signOut} from './privateWorkspace';
import './account.css';

const OPEN_DRAFT = 'Your open invoice';

/** Names the records that log-out removes for good, because only this device has them. */
export function useOnlyOnDevice(owner: string | undefined): () => readonly string[] {
  const {owner: recordsOf, dirty, draftSender, draftLogo, lastNumber} = useDraft();
  const paid = useSubscription();
  return () => {
    if (!owner) return [];
    const records = dirty ? [OPEN_DRAFT] : [];
    // Words on a page with its own Save are in no account until they are saved.
    if (hasUnsaved(recordsOf)) records.push('What you wrote and didn’t save yet');
    // Premium keeps clients, the business name and the logo in the account.
    if (!paid) {
      const clients = savedClients(owner);
      if (clients) records.push(clients);
      if (draftSender || draftLogo) records.push('Your business name and logo');
      if (lastNumber) records.push(`Your invoice numbering, now at ${lastNumber}`);
    }
    const chats = readChats(owner);
    if (Array.isArray(chats) && chats.length) records.push('Your chats with Aries');
    return records;
  };
}

function savedClients(owner: string): string | null {
  try {
    const count = localContacts(owner).length;
    return count ? count + (count === 1 ? ' client' : ' clients') : null;
  } catch { return 'Your clients'; }
}

/**
 * The one question before an account leaves this device. `clears` names what goes for good; without it the text
 * covers everything. `leave` is what happens on yes and answers false when it could not be done.
 */
export function LogoutDialog({owner, clears, leave = signOut, onBack, onClose, onOpenDraft}: {
  owner: string; clears?: readonly string[]; leave?: (owner:string) => Promise<boolean>; onBack?: () => void; onClose: () => void; onOpenDraft?: () => void;
}) {
  const paid = useSubscription();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function logout() {
    setBusy(true);
    setFailed(false);
    const left = await leave(owner).catch(() => false);
    setBusy(false);
    if (left) onClose(); else setFailed(true);
  }
  return <Dialog open title="Log out and clear device data?" size="sm" busy={busy} onBack={onBack} onClose={onClose}
    description={clears ? 'Logging out removes these from this device. You can’t get them back.'
      : 'Logging out removes this account’s open invoice, contacts and chats from this device. You can’t get them back.'}>
    {clears && <ul className="logout-clears">{clears.map(record => <li key={record}>{record}</li>)}</ul>}
    {clears && paid && <p className="field-hint">Everything saved to your account stays.</p>}
    {onOpenDraft && clears?.includes(OPEN_DRAFT) &&
      <button type="button" className="button secondary block" disabled={busy} onClick={onOpenDraft}>Open the invoice first</button>}
    {failed && <p role="alert" className="field-error">Couldn’t log out. Check your connection and try again.</p>}
    <div className="button-row stretch">
      <button type="button" className="button secondary" data-autofocus disabled={busy} onClick={onBack ?? onClose}>Cancel</button>
      <button type="button" className="button danger" disabled={busy} onClick={() => void logout()}>{busy ? 'Logging out…' : 'Log out and clear'}</button>
    </div>
  </Dialog>;
}
