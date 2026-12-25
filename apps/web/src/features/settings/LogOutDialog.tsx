import {useState} from 'react';
import {Dialog} from '../../components/ui/Dialog';
import {useSubscription} from '../../lib/entitlement';
import {signOut} from '../account/privateWorkspace';

/** Logging out empties this device, so it asks first and says what to keep. */
export function LogOutDialog({open, onClose}: {open: boolean; onClose: () => void}) {
  const paid = useSubscription();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function leave() {
    setBusy(true);
    setFailed(false);
    const ok = await signOut().catch(() => false);
    setBusy(false);
    setFailed(!ok);
  }

  return <Dialog open={open} onClose={onClose} busy={busy} size="sm" title="Log out of Vayad?"
    description="This removes your drafts, contacts, chats and business details from this device.">
    <p>{paid ? 'Records you saved to your account stay there. Save an open draft first to keep it.'
      : 'On the Free plan your drafts and contacts are kept only on this device. Download a PDF first to keep a copy.'}</p>
    {failed && <p role="alert">You are still signed in. Check your connection and try again.</p>}
    <div className="button-row stretch">
      <button type="button" className="button secondary" data-autofocus disabled={busy} onClick={onClose}>Stay signed in</button>
      <button type="button" className="button danger" disabled={busy} onClick={() => void leave()}>{busy ? 'Logging out…' : 'Log out'}</button>
    </div>
  </Dialog>;
}
