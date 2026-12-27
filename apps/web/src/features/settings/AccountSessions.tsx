import {useState} from 'react';
import type {User} from '@supabase/supabase-js';
import {Dialog} from '../../components/ui/Dialog';
import {SignInPrompt} from '../../components/ui/SignInPrompt';
import {workspace} from '../../utils/supabase/client';

export function AccountSessions({user, onSignIn}: {user: User | null; onSignIn: () => void}) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  if (!user || !workspace) return <SignInPrompt title="Sign in to manage your devices" onSignIn={onSignIn} available={workspace !== null}>
    Sign out of devices you no longer use.</SignInPrompt>;

  async function revokeOtherSessions() {
    if (!workspace || busy) return;
    setBusy(true);
    setMessage('');
    try {
      const {error} = await workspace.auth.signOut({scope: 'others'});
      setMessage(error ? 'Your other devices are still signed in. Try again.' : 'Done. Other devices will be asked to sign in again shortly.');
    } catch {
      setMessage('Vayad couldn’t reach the sign-in service. Try again.');
    } finally {
      setBusy(false);
      setConfirm(false);
    }
  }

  return <div className="card panel-card">
    <dl className="facts"><div><dt>This device</dt><dd>Signed in</dd></div></dl>
    <p>Lost a phone, or used a computer that isn’t yours? Sign out everywhere else. You stay signed in here.</p>
    <div><button type="button" className="button secondary" onClick={() => setConfirm(true)}>Sign out other devices</button></div>
    <p role="status" className="field-hint">{message}</p>
    <Dialog open={confirm} onClose={() => setConfirm(false)} title="Sign out other devices?" busy={busy} size="sm"
      description="Other devices are signed out within a short time. Vayad then shows nothing of yours there until you sign in again.">
      <div className="button-row stretch"><button type="button" className="button secondary" data-autofocus onClick={() => setConfirm(false)} disabled={busy}>Cancel</button>
        <button type="button" className="button primary" onClick={() => void revokeOtherSessions()} disabled={busy}>{busy ? 'Signing out…' : 'Sign out'}</button></div>
    </Dialog>
  </div>;
}
