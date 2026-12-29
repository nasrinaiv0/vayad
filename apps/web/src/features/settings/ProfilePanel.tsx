import {StoreBilling} from '../premium/StoreBilling';
import {useState, type FormEvent} from 'react';
import type {User} from '@supabase/supabase-js';
import {LogOut, Users, Wallet} from 'lucide-react';
import {Address} from '../../components/ui/Address';
import {Dialog} from '../../components/ui/Dialog';
import {SignInPrompt} from '../../components/ui/SignInPrompt';
import {SaveButton} from '../../components/ui/SaveButton';
import {useSubscription} from '../../lib/entitlement';
import {assertPersonalSession} from '../../lib/personalRecords';
import type {Route} from '../../lib/router';
import {NOT_SAVED, useUnsavedText} from '../../lib/unsaved';
import {fixtureWorkspace, workspace} from '../../utils/supabase/client';
import {deviceSlot} from '../account/deviceAccounts';
import {signOut} from '../account/privateWorkspace';
import {Block, LinkRow} from './SettingsParts';

export function ProfilePanel({user, demoActive, onOpen, onSignIn}: {
  user: User | null; demoActive: boolean; onOpen: (route: Route) => void; onSignIn: () => void;
}) {
  const paid = useSubscription();
  const [removing, setRemoving] = useState(false);
  return <div className="panel-stack">
    {user ? <ProfileForm key={user.id} user={user}/> : <SignInPrompt title="Sign in to edit your profile" onSignIn={onSignIn} available={workspace !== null}>
      Your name appears in your workspace on every device you sign in to.</SignInPrompt>}
    <Block anchor="plan" title="Plan & usage">
      <div className="card panel-card"><dl className="facts">
        <div><dt>Plan</dt><dd>{demoActive ? 'Demo' : paid ? 'Premium' : 'Free'}</dd></div>
        <div><dt>Your invoices</dt><dd>{demoActive ? 'Sample data' : paid ? 'On this device and in your account' : 'On this device until you log out'}</dd></div>
        {!demoActive && <div><dt>Accounts on this device</dt><dd>{paid ? 'Up to 3' : '1'}</dd></div>}
      </dl></div>
      {(!paid || fixtureWorkspace) && <ul className="card grouped"><LinkRow icon={Wallet} title="See Vayad Premium"
        sub="Compare the plans. Premium can’t be bought yet." onClick={() => onOpen({view: 'premium'})}/></ul>}
      <StoreBilling/>
    </Block>
    {(paid || (user && !fixtureWorkspace)) && <Block anchor="more" title="More">
      <ul className="card grouped">
        {paid && <LinkRow icon={Users} title="Shared business workspace" sub="Defaults for a business you share"
          onClick={() => onOpen({view: 'settings', section: 'business'})}/>}
        {user && !fixtureWorkspace && <LinkRow icon={LogOut} title="Remove from this device" leads={false}
          sub="Logs out and frees one of your account spots" onClick={() => setRemoving(true)}/>}
      </ul>
    </Block>}
    {user && <RemoveDialog owner={user.id} open={removing} onClose={() => setRemoving(false)}/>}
  </div>;
}

function ProfileForm({user}: {user: User}) {
  const [saved, setSaved] = useState(typeof user.user_metadata.display_name === 'string' ? user.user_metadata.display_name : '');
  const {text: name, write: setName, forget, waiting} = useUnsavedText('display-name', saved);
  const [message, setMessage] = useState(waiting ? NOT_SAVED : '');
  const [busy, setBusy] = useState(false);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!workspace || busy || name.trim() === saved) return;
    setBusy(true);
    setMessage('');
    try {
      const signal = new AbortController().signal;
      await assertPersonalSession(user.id, signal);
      const {error, data} = await workspace.auth.updateUser({data: {display_name: name.trim()}});
      await assertPersonalSession(user.id, signal);
      if (error || data.user?.id !== user.id) throw new Error('Not saved');
      forget();
      setSaved(name.trim());
      setMessage('Profile saved.');
    } catch {
      setMessage('Your profile wasn’t saved. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  return <form className="card panel-card" onSubmit={event => void save(event)}>
    <label className="field"><span className="field-label">Display name</span>
      <input value={name} maxLength={80} autoComplete="name" onChange={event => { setName(event.target.value); setMessage(''); }}/></label>
    <dl className="facts"><div><dt>Email</dt><dd>{user.email ? <Address email={user.email}/> : 'Not shared'}</dd></div></dl>
    <div><SaveButton label="Save profile" changed={name.trim() !== saved} busy={busy}/></div>
    <p className="field-hint" role="status">{message}</p>
  </form>;
}

function RemoveDialog({owner, open, onClose}: {owner: string; open: boolean; onClose: () => void}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function remove() {
    setBusy(true);
    setFailed(false);
    try {
      await deviceSlot(owner, false, true);
      if (!await signOut()) setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return <Dialog open={open} title="Remove this account from the device?" busy={busy} onClose={onClose} size="sm"
    description="This logs you out and frees one account spot. Your open invoice, contacts, chats and business details leave this device.">
    <p>Save or download anything you want to keep first. Your account itself stays.</p>
    {failed && <p role="alert">The account is still here. Check your connection and try again.</p>}
    <div className="button-row stretch">
      <button type="button" className="button secondary" data-autofocus disabled={busy} onClick={onClose}>Cancel</button>
      <button type="button" className="button danger" disabled={busy} onClick={() => void remove()}>{busy ? 'Removing…' : 'Remove and log out'}</button>
    </div>
  </Dialog>;
}
