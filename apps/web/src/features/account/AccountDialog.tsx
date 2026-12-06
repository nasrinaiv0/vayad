import {useState, type FormEvent} from 'react';
import type {User} from '@supabase/supabase-js';
import {Building, LogOut, Plus, UserPlus} from 'lucide-react';
import {Dialog} from '../../components/ui/Dialog';
import {Avatar, Badge, Icon, Segmented} from '../../components/ui/primitives';
import {privateStorageConfigured, signIn, signOut} from './privateWorkspace';
import {clearDraft} from '../../lib/draft';

export type WorkspaceChoice = 'personal' | 'demo';

interface AccountDialogProps {
  open: boolean;
  onClose: () => void;
  user: User | null;
  demoAvailable: boolean;
  active: WorkspaceChoice;
  onSwitch: (choice: WorkspaceChoice) => void;
  startWithSignIn?: boolean;
}

export function AccountDialog({open, onClose, user, demoAvailable, active, onSwitch, startWithSignIn = false}: AccountDialogProps) {
  const [tab, setTab] = useState<'personal' | 'business'>(active === 'demo' ? 'business' : 'personal');
  const [signingIn, setSigningIn] = useState(startWithSignIn);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setMessage('');
    try {
      const ok = await signIn(String(fields.get('email') ?? ''), String(fields.get('password') ?? ''));
      if (ok) { onSwitch('personal'); setSigningIn(false); onClose(); } else setMessage('Sign-in failed. Check your details and try again.');
    } catch {
      setMessage('Sign-in is unavailable. Try again.');
    } finally {
      setBusy(false);
    }
  }
  async function logout() {
    setBusy(true);
    const ok = await signOut().catch(() => false);
    setBusy(false);
    if (!ok) { setMessage('Sign-out failed. Try again.'); return; }
    // Shared devices: the next person must not find this account's unsaved draft.
    if (user) clearDraft(user.id);
    onClose();
  }

  return <Dialog open={open} onClose={() => { setMessage(''); setSigningIn(startWithSignIn); onClose(); }} title={signingIn ? 'Sign in to Vayad' : 'Switch account'} busy={busy} size="sm">
    {signingIn ? <form onSubmit={submit} className="form-stack">
      <label className="field"><span className="field-label">Email address</span><input required name="email" type="email" autoComplete="username"/></label>
      <label className="field"><span className="field-label">Password</span><input required name="password" type="password" autoComplete="current-password"/></label>
      <button className="button primary block" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      {!startWithSignIn && <button type="button" className="button ghost block" onClick={() => setSigningIn(false)}>Back</button>}
    </form> : <>
      <Segmented label="Account type" value={tab} onChange={setTab} options={[{value: 'personal', label: 'Personal'}, {value: 'business', label: 'Business'}]}/>
      <ul className="account-list">
        {tab === 'personal' ? <li>
          <button type="button" className="account-row" disabled={!user} aria-current={user && active === 'personal' ? 'true' : undefined} onClick={() => { onSwitch('personal'); onClose(); }}>
            <Avatar name={user?.email ?? 'P'} size="sm"/>
            <span className="row-main"><strong>Personal workspace</strong><small>{user?.email ?? 'Not signed in'}</small></span>
            {user && active === 'personal' && <Badge tone="positive">Active</Badge>}
          </button>
        </li> : <>
          {demoAvailable && <li><button type="button" className="account-row" aria-current={active === 'demo' ? 'true' : undefined} onClick={() => { onSwitch('demo'); onClose(); }}>
            <Avatar name="Horizon" size="sm"/>
            <span className="row-main"><strong>Horizon</strong><small>Business workspace · fictional sample</small></span>
            {active === 'demo' && <Badge tone="positive">Active</Badge>}
          </button></li>}
          <li className="account-row muted" aria-disabled="true"><span className="row-icon ghost"><Icon as={Building} size={18}/></span>
            <span className="row-main"><strong>Create business workspace</strong><small>Teams and roles need server-side setup</small></span><Badge>Soon</Badge></li>
        </>}
      </ul>
      <ul className="account-actions">
        {privateStorageConfigured && <li><button type="button" className="account-action" onClick={() => setSigningIn(true)}><Icon as={user ? UserPlus : Plus} size={18}/>{user ? 'Use another account' : 'Sign in'}</button></li>}
        {user && <li><button type="button" className="account-action danger" disabled={busy} onClick={() => void logout()}><Icon as={LogOut} size={18}/>Log out</button></li>}
      </ul>
      {!privateStorageConfigured && <p className="fine-print">Sign-in isn't configured in this build.</p>}
      <div className="account-brand"><img src="/branding/original/stores/google-play-512.png" alt="Vayad app icon" width={28} height={28}/><span>Vayad · draft workspace</span></div>
    </>}
    <p role="status" className="field-hint">{message}</p>
  </Dialog>;
}
