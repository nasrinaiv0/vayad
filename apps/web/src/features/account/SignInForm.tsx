import {useLayoutEffect, useRef, useState, type FormEvent} from 'react';
import {CircleAlert, LockKeyhole, Mail} from 'lucide-react';
import {Icon} from '../../components/ui/primitives';
import {useSound} from '../../lib/sound';
import {android} from '../../utils/android';
import {PolicyLinks} from '../settings/PolicyLinks';
import {EmailCode} from './EmailCode';
import {sendEmailCode, signInWithPassword, signInWithProvider, verifyEmailCode,
  type EmailAuthFailure, type EmailAuthResult, type OAuthProvider} from './privateWorkspace';
import {AppleMark, GoogleMark} from './ProviderMarks';
import {TermsLine} from '../settings/TermsLine';

/** What each email sign-in failure tells the person (the address is blamed only when it is invalid). */
const EMAIL_FAILURE: Record<EmailAuthFailure, string> = {
  'rate-limited': 'Too many codes were requested. Wait a minute, then try again.',
  'invalid-address': "That email address isn't valid. Check it and try again.",
  'email-unavailable': "We can't send sign-in emails right now. Use Apple or Google, or try again later.",
  disabled: 'Email sign-in is turned off right now. Use Apple or Google.',
  'code-wrong': 'That code didn’t work. Check the digits, or send a new one.',
  'password-rejected': 'Check your email and password and try again.',
  'password-limited': 'Too many attempts. Wait a moment, then try again.',
  'password-unavailable': 'Password sign-in is unavailable. Try again later.',
  unknown: 'We could not send a code right now. Try again.',
};

export function SignInForm({busy, setBusy, onExit, existingOnly=false}: {
  existingOnly?: boolean;
  busy: boolean; setBusy: (value:boolean) => void; onExit: () => void;
}) {
  const [message, setMessage] = useState('');
  /** Which control a sign-in failure belongs to; only an invalid address marks the email field invalid. */
  const [failure, setFailure] = useState<{source: 'provider' | 'email'; invalidAddress: boolean}>({source: 'email', invalidAddress: false});

  const [codeSentTo, setCodeSentTo] = useState<string | null>(null);
  const [lastEmail, setLastEmail] = useState('');
  const [stepBack, setStepBack] = useState(false);
  const [passwordMode, setPasswordMode] = useState(false);
  const usingPassword = passwordMode && !existingOnly;
  const emailInput = useRef<HTMLInputElement>(null);
  const passwordInput = useRef<HTMLInputElement>(null);
  const sound = useSound();

  // Keep credentials out of component state, history and suspended WebViews.
  useLayoutEffect(() => {
    if (!usingPassword || !passwordInput.current) return;
    const input = passwordInput.current;
    const email = emailInput.current;
    if (email?.value && email.validity.valid) input.focus();
    else email?.focus();
    const clearHidden = () => { if (document.hidden) clearPassword(); };
    document.addEventListener('visibilitychange', clearHidden);
    window.addEventListener('pagehide', clearPassword);
    return () => {
      input.value = '';
      document.removeEventListener('visibilitychange', clearHidden);
      window.removeEventListener('pagehide', clearPassword);
    };
  }, [usingPassword]);

  function clearPassword() {
    if (passwordInput.current) passwordInput.current.value = '';
  }

  function switchMethod() {
    if (usingPassword) emailInput.current?.focus();
    clearPassword();
    setMessage('');
    setPasswordMode(!usingPassword);
  }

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
  function provider(name: OAuthProvider) {
    clearPassword();
    void attempt(() => signInWithProvider(name), `${name === 'apple' ? 'Apple' : 'Google'} sign-in is unavailable. Try email instead.`, () => undefined, 'provider');
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const email = String(new FormData(event.currentTarget).get('email') ?? '').trim();
    setLastEmail(email);
    if (usingPassword) {
      const password = passwordInput.current?.value;
      if (!password) return;
      clearPassword();
      void attempt(() => signInWithPassword(email, password), EMAIL_FAILURE['password-unavailable'], onExit);
      return;
    }
    void attempt(() => sendEmailCode(email, existingOnly), 'We could not send a code right now. Try again.', () => { sound('advance'); setStepBack(false); setCodeSentTo(email); });
  }
  return <div className="signin form-stack">
      {codeSentTo === null ? <div className="signin-step" key="email" data-direction={stepBack ? 'back' : 'forward'}>
        {existingOnly ? <p className="field-hint">Use your existing account email. Verification alone won’t delete your account.</p> : android ? null : <>
        <button type="button" className="button provider provider-apple block" disabled={busy} onClick={() => provider('apple')}><AppleMark/>Continue with Apple</button>
        <button type="button" className="button provider provider-google block" disabled={busy} onClick={() => provider('google')}><GoogleMark/>Continue with Google</button>
        {message && failure.source === 'provider' && <p role="alert" className="signin-error"><Icon as={CircleAlert} size={17}/><span>{message}</span></p>}
        <p className="signin-divider"><span>or</span></p></>}
        <form onSubmit={submit} className="form-stack" method="post">
          <label className="field"><span className="field-label">Email address</span><span className="signin-email"><Icon as={Mail} size={18}/>
            <input ref={emailInput} autoCapitalize="none" spellCheck={false} autoFocus={stepBack} required name="email"
            placeholder="you@example.com" type="email" autoComplete={usingPassword ? 'username' : 'email'} inputMode="email"
            defaultValue={lastEmail} disabled={busy && usingPassword}
            aria-invalid={(message !== '' && failure.source === 'email' && failure.invalidAddress) || undefined}
            aria-describedby={message && failure.source === 'email' ? 'signin-error' : undefined} onInput={() => { if (message) setMessage(''); }}/></span></label>
          {usingPassword && <label className="field"><span className="field-label">Password</span>
            <span className="signin-email"><Icon as={LockKeyhole} size={18}/>
              <input ref={passwordInput} type="password" required autoComplete="current-password" autoCapitalize="none"
                spellCheck={false} disabled={busy} aria-describedby={message && failure.source === 'email' ? 'signin-error' : undefined}
                onInput={() => { if (message) setMessage(''); }}/>
            </span>
          </label>}
          {message && failure.source === 'email' && <p role="alert" id="signin-error" className="signin-error"><Icon as={CircleAlert} size={17}/><span>{message}</span></p>}
          <button className={'button primary block' + (busy ? ' is-sending' : '')} disabled={busy}>
            {usingPassword ? (busy ? 'Signing in…' : 'Sign in') : (busy ? 'Sending…' : 'Email me a sign-in code')}
          </button>
          {!existingOnly && <button type="button" className="link-button" disabled={busy} onClick={switchMethod}>
            {usingPassword ? 'Use an email code' : 'Use a password'}
          </button>}
        </form>
      </div> : <div className="signin-step" key="code" data-direction="forward">
        <EmailCode email={codeSentTo} verify={code => verifyEmailCode(codeSentTo, code)} resend={() => sendEmailCode(codeSentTo, existingOnly)}
          messageFor={result => result.ok ? '' : emailFailure(result.reason)}
          onDifferentEmail={() => { setStepBack(true); setCodeSentTo(null); setMessage(''); }}
          onSignedIn={onExit}/>
      </div>}
      {!existingOnly && codeSentTo === null && <TermsLine usingPassword={usingPassword}/>}
      {existingOnly && <a className="link-button" href="/delete-account">Deletion help</a>}
      <PolicyLinks compact/>
    </div>;
}
