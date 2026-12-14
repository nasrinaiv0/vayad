import {useState} from 'react';
import type {User} from '@supabase/supabase-js';
import {Dialog} from '../../components/ui/Dialog';
import {SignInPrompt} from '../../components/ui/SignInPrompt';
import {workspace} from '../../utils/supabase/client';

export function AccountSessions({user, onSignIn}: {user: User | null; onSignIn: () => void}) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  if (!user || !workspace) return <SignInPrompt title="Sign in to review your sessions" onSignIn={onSignIn} available={workspace !== null}>
    See where you’re signed in and sign out of devices you no longer use.</SignInPrompt>;

  async function revokeOtherSessions() {
    if (!workspace || busy) return;
    setBusy(true);
    setMessage('');
    try {
      const {error} = await workspace.auth.signOut({scope: 'others'});
      setMessage(error ? 'Could not end other sessions. Try again.' : 'Other sessions can no longer refresh. Existing access expires with its token.');
    } catch {
      setMessage('Could not reach the sign-in service. Try again.');
    } finally {
      setBusy(false);
      setConfirm(false);
    }
  }

  return <div className="card panel-card">
    <dl className="facts"><div><dt>This browser</dt><dd>Signed in</dd></div></dl>
    <p>End sessions in other browsers and devices while staying signed in here.</p>
    <div><button type="button" className="button secondary" onClick={() => setConfirm(true)}>End other sessions</button></div>
    <p role="status" className="field-hint">{message}</p>
    <Dialog open={confirm} onClose={() => setConfirm(false)} title="End other sessions?" busy={busy} size="sm"
      description="Other browsers and devices will need to sign in again after their tokens expire.">
      <div className="button-row stretch"><button type="button" className="button secondary" onClick={() => setConfirm(false)} disabled={busy}>Cancel</button>
        <button type="button" className="button primary" onClick={() => void revokeOtherSessions()} disabled={busy}>End sessions</button></div>
    </Dialog>
  </div>;
}
