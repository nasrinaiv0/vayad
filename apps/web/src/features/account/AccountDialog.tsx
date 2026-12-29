import {useState} from 'react';
import type {User} from '@supabase/supabase-js';
import {Building, LogOut, Plus, UserPlus} from 'lucide-react';
import {BrandMark} from '../../components/ui/BrandMark';
import {Dialog} from '../../components/ui/Dialog';
import {Avatar, Badge, Icon, Segmented} from '../../components/ui/primitives';
import {useSubscription} from '../../lib/entitlement';
import type {Route} from '../../lib/router';
import {fixtureWorkspace} from '../../utils/supabase/client';
import {AddAccount} from './AddAccount';
import {AccountPanel} from './AccountPanel';
import {LogoutDialog, useOnlyOnDevice} from './LogoutDialog';
import {privateStorageConfigured, signOut} from './privateWorkspace';
import {SignInForm} from './SignInForm';

export type WorkspaceChoice = 'personal' | 'demo';

interface AccountDialogProps {
  open: boolean;
  onClose: () => void;
  user: User | null;
  demoAvailable: boolean;
  active: WorkspaceChoice;
  onSwitch: (choice: WorkspaceChoice) => void;
  startWithSignIn?: boolean;
  onOpen: (route: Route) => void;
}

export function AccountDialog({open, onClose, user, demoAvailable, active, onSwitch, onOpen, startWithSignIn = false}: AccountDialogProps) {
  const paid = useSubscription();
  const [tab, setTab] = useState<'personal' | 'business'>(active === 'demo' ? 'business' : 'personal');
  const [signingIn, setSigningIn] = useState(startWithSignIn);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  /** What log-out would remove for good, while the question about it is open. */
  const [clears, setClears] = useState<readonly string[]>([]);
  const onlyOnDevice = useOnlyOnDevice(user?.id);
  async function logout() {
    if (!user) return;
    const records = onlyOnDevice();
    if (records.length) { setClears(records); return; }
    setBusy(true);
    const ok = await signOut(user.id).catch(() => false);
    setBusy(false);
    if (!ok) { setMessage('Sign-out failed. Try again.'); return; }
    onClose();
  }

  if (user && clears.length) return <LogoutDialog owner={user.id} clears={clears} onBack={() => setClears([])} onClose={onClose}
    onOpenDraft={() => { onClose(); onOpen({view: 'invoice-editor'}); }}/>;
  if (user && !fixtureWorkspace && signingIn) return <AddAccount owner={user.id} paid={paid} back={()=>setSigningIn(false)} close={onClose}
    openDraft={()=>{onClose();onOpen({view:'invoice-editor'});}}/>;
  if (user && !fixtureWorkspace) return <AccountPanel user={user} paid={paid} busy={busy} message={message}
    logout={() => void logout()} switchAccount={() => { setMessage(''); setSigningIn(true); }} close={onClose} open={route=>{onClose(); onOpen(route);}}/>;

  return <Dialog open={open} onClose={() => { setMessage(''); setSigningIn(startWithSignIn); onClose(); }} title={signingIn ? 'Sign in to Vayad' : 'Switch account'} busy={busy} size="sm"
    onBack={signingIn && !startWithSignIn ? () => setSigningIn(false) : undefined}>
    {signingIn ? <SignInForm busy={busy} setBusy={setBusy} onExit={() => { onSwitch('personal'); onClose(); }}/> : <>
      {fixtureWorkspace && <Segmented label="Account type" value={tab} onChange={setTab} options={[{value: 'personal', label: 'Personal'}, {value: 'business', label: 'Business'}]}/>}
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
        {privateStorageConfigured && <li><button type="button" className="account-action" disabled={busy} onClick={() => {
          if (user && !fixtureWorkspace) void logout();
          else { setMessage(''); setSigningIn(true); }
        }}><Icon as={user ? UserPlus : Plus} size={18}/>{user ? 'Use another account' : 'Sign in'}</button></li>}
        {user && <li><button type="button" className="account-action danger" disabled={busy} onClick={() => void logout()}><Icon as={LogOut} size={18}/>Log out</button></li>}
      </ul>
      {!privateStorageConfigured && <p className="fine-print">Sign-in isn't configured in this build.</p>}
      <div className="account-brand"><BrandMark size={28} label="Vayad"/><span>Vayad</span></div>
    </>}
    {!signingIn && <p role="status" className="field-hint">{message}</p>}
  </Dialog>;
}
