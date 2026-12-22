import {android} from '../../utils/android';
import {useSubscription} from '../../lib/entitlement';
import type {Route} from '../../lib/router';
import {AccountPanel} from './AccountPanel';
import {useState, type FormEvent} from 'react';
import type {User} from '@supabase/supabase-js';
import {Mail, Building, LogOut, Plus, UserPlus, CircleAlert} from 'lucide-react';
import {BrandMark} from '../../components/ui/BrandMark';
import {Dialog} from '../../components/ui/Dialog';
import {Avatar, Badge, Icon, Segmented} from '../../components/ui/primitives';
import {privateStorageConfigured, sendEmailCode, signInWithProvider, signOut, verifyEmailCode, type EmailAuthFailure, type EmailAuthResult, type OAuthProvider} from './privateWorkspace';
import {AppleMark, GoogleMark} from './ProviderMarks';
import {useSound} from '../../lib/sound';
import {PolicyLinks} from '../settings/Policies';
import {EmailCode} from './EmailCode';
import {fixtureWorkspace} from '../../utils/supabase/client';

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

/** What each email sign-in failure tells the person (the address is blamed only when it is invalid). */
const EMAIL_FAILURE: Record<EmailAuthFailure, string> = {
  'rate-limited': 'Too many codes were requested. Wait a minute, then try again.',
  'invalid-address': "That email address isn't valid. Check it and try again.",
  'email-unavailable': "We can't send sign-in emails right now. Use Apple or Google, or try again later.",
  disabled: 'Email sign-in is turned off right now. Use Apple or Google.',
  'code-expired': 'That code has expired or was already used. Send a new one.',
  'code-wrong': 'That code did not work. Check it or send a new one.',
  unknown: 'We could not send a code right now. Try again.',
};

export function AccountDialog({open, onClose, user, demoAvailable, active, onSwitch, onOpen, startWithSignIn = false}: AccountDialogProps) {
  const paid = useSubscription();
  const [tab, setTab] = useState<'personal' | 'business'>(active === 'demo' ? 'business' : 'personal');
  const [signingIn, setSigningIn] = useState(startWithSignIn);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function logout() {
    setBusy(true);
    const ok = await signOut().catch(() => false);
    setBusy(false);
    if (!ok) { setMessage('Sign-out failed. Try again.'); return; }
    onClose();
  }

  if (user && !fixtureWorkspace) return <AccountPanel user={user} paid={paid} busy={busy} message={message}
    logout={() => void logout()} close={onClose} open={route=>{onClose(); onOpen(route);}}/>;

  return <Dialog open={open} onClose={() => { setMessage(''); setSigningIn(startWithSignIn); onClose(); }} title={signingIn ? 'Sign in to Vayad' : 'Switch account'} busy={busy} size="sm">
    {signingIn ? <SignInForm busy={busy} setBusy={setBusy} onExit={() => { onSwitch('personal'); onClose(); }} onBack={startWithSignIn ? null : () => setSigningIn(false)}/> : <>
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

export function SignInForm({busy, setBusy, onExit, onBack, existingOnly=false}: {
  existingOnly?: boolean;
  busy: boolean; setBusy: (value:boolean) => void; onExit: () => void; onBack: (() => void) | null;
}) {
  const [message, setMessage] = useState('');
  /** Which control a sign-in failure belongs to; only an invalid address marks the email field invalid. */
  const [failure, setFailure] = useState<{source: 'provider' | 'email'; invalidAddress: boolean}>({source: 'email', invalidAddress: false});

  const [codeSentTo, setCodeSentTo] = useState<string | null>(null);
  const [lastEmail, setLastEmail] = useState('');
  const [stepBack, setStepBack] = useState(false);
  const sound = useSound();

  function emailFailure(reason: EmailAuthFailure) {
    if (existingOnly && (reason === 'email-unavailable' || reason === 'disabled')) {
      return 'Email sign-in is unavailable. Try again later or open Deletion help to reach our privacy team.';
    }
    if (android && (reason === 'email-unavailable' || reason === 'disabled')) {
      return 'Email sign-in is unavailable. Try again later or contact support@nasrinai.com.';
    }
    return EMAIL_FAILURE[reason];
  }
  async function attempt(action: () => Promise<boolean | EmailAuthResult>, fallback: string, onSuccess: () => void, source: 'provider' | 'email' = 'email') {
    if (busy) return;
    setBusy(true);
    setFailure({source, invalidAddress:false});
    setMessage('');
    try {
      const outcome = await action();
      if (outcome === true || (typeof outcome === 'object' && outcome.ok)) { onSuccess(); return; }
      const reason = typeof outcome === 'object' && !outcome.ok ? outcome.reason : null;
      setFailure({source, invalidAddress: reason === 'invalid-address'});
      setMessage(reason ? emailFailure(reason) : fallback);
    } catch {
      setMessage('Sign-in is unavailable. Try again.');
    } finally {
      setBusy(false);
    }
  }
  // Apple and Google leave the page and come back signed in (see signInRedirect).
  const provider = (name: OAuthProvider) => void attempt(() => signInWithProvider(name), `${name === 'apple' ? 'Apple' : 'Google'} sign-in is unavailable. Try email instead.`, () => undefined, 'provider');
  function sendCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get('email') ?? '').trim();
    setLastEmail(email);
    void attempt(() => sendEmailCode(email, existingOnly), 'We could not send a code right now. Try again.', () => { sound('advance'); setStepBack(false); setCodeSentTo(email); });
  }
  return <div className="signin form-stack">
      {codeSentTo === null ? <div className="signin-step" key="email" data-direction={stepBack ? 'back' : 'forward'}>
        {existingOnly ? <p className="field-hint">Use your existing account email. Verification alone won’t delete your account.</p> : android ? null : <>
        <button type="button" className="button provider provider-apple block" disabled={busy} onClick={() => provider('apple')}><AppleMark/>Continue with Apple</button>
        <button type="button" className="button provider provider-google block" disabled={busy} onClick={() => provider('google')}><GoogleMark/>Continue with Google</button>
        {message && failure.source === 'provider' && <p role="alert" className="signin-error"><Icon as={CircleAlert} size={17}/><span>{message}</span></p>}
        <p className="signin-divider"><span>or</span></p></>}
        <form onSubmit={sendCode} className="form-stack">
          <label className="field"><span className="field-label">Email address</span><span className="signin-email"><Icon as={Mail} size={18}/><input autoCapitalize="none" spellCheck={false} autoFocus={stepBack} required name="email" placeholder="you@example.com" type="email" autoComplete="email" inputMode="email" defaultValue={lastEmail}
            aria-invalid={(message !== '' && failure.source === 'email' && failure.invalidAddress) || undefined}
            aria-describedby={message && failure.source === 'email' ? 'signin-error' : undefined} onInput={() => { if (message) setMessage(''); }}/></span></label>
          {/* The reason sits with the field and button it belongs to, not at the bottom of the sheet. */}
          {message && failure.source === 'email' && <p role="alert" id="signin-error" className="signin-error"><Icon as={CircleAlert} size={17}/><span>{message}</span></p>}
          <button className={'button primary block' + (busy ? ' is-sending' : '')} disabled={busy}>{busy ? 'Sending…' : 'Email me a sign-in code'}</button>
        </form>
      </div> : <div className="signin-step" key="code" data-direction="forward">
        <EmailCode email={codeSentTo} verify={code => verifyEmailCode(codeSentTo, code)} resend={() => sendEmailCode(codeSentTo, existingOnly)}
          messageFor={result => result.ok ? '' : emailFailure(result.reason)}
          onDifferentEmail={() => { setStepBack(true); setCodeSentTo(null); setMessage(''); }}
          onSignedIn={onExit}/>
      </div>}
      {!existingOnly && codeSentTo === null && <p className="field-hint signin-fine">New here? Signing in creates your account.</p>}
      {existingOnly && <a className="link-button" href="/delete-account">Deletion help</a>}
      <PolicyLinks compact/>
      {onBack && codeSentTo === null && <button type="button" className="button ghost block" onClick={onBack}>Back</button>}
    </div>;
}
