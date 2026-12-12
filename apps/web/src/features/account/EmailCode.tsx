import {useEffect, useRef, useState, type CSSProperties, type FormEvent} from 'react';
import {Mail} from 'lucide-react';
import {Icon} from '../../components/ui/primitives';
import {useSound} from '../../lib/sound';
import type {EmailAuthResult} from './privateWorkspace';
import {celebrateSignIn} from './SignInCelebration';

const CODE_LENGTH = 6;
/** Matches Supabase's minimum interval between emails to one address. */
const RESEND_SECONDS = 60;
/** Long enough to see the success state before the dialog closes. */
const SUCCESS_HOLD_MS = 950;
/** Time the error shake plays before the code clears for another try. */
const ERROR_CLEAR_MS = 450;

type Phase = 'entering' | 'verifying' | 'error' | 'success';

/**
 * Code step of email sign-in. One real input (so iOS and Android can autofill the code from the
 * email) sits over six visual cells. A full code submits itself; a wrong code shakes and clears; a
 * correct one fills the cells green, draws a check, then hands back to the dialog.
 */
export function EmailCode({email, verify, resend, messageFor, onDifferentEmail, onSignedIn}: {
  email: string;
  verify: (code: string) => Promise<EmailAuthResult>;
  resend: () => Promise<EmailAuthResult>;
  messageFor: (result: EmailAuthResult) => string;
  onDifferentEmail: () => void;
  onSignedIn: () => void;
}) {
  const sound = useSound();
  const input = useRef<HTMLInputElement>(null);
  const [code, setCode] = useState('');
  const [phase, setPhase] = useState<Phase>('entering');
  const [message, setMessage] = useState('');
  const [resending, setResending] = useState(false);
  const transition = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(transition.current), []);
  const [resendAt, setResendAt] = useState(() => Date.now() + RESEND_SECONDS * 1000);
  const [now, setNow] = useState(() => Date.now());
  const wait = Math.max(0, Math.ceil((resendAt - now) / 1000));

  // The step mounts after the email is sent: put the cursor in the code straight away.
  useEffect(() => { input.current?.focus(); }, []);

  useEffect(() => {
    if (wait === 0) return undefined;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [wait]);

  async function submit(value: string) {
    if (resending || value.length !== CODE_LENGTH || phase === 'verifying' || phase === 'success') return;
    window.clearTimeout(transition.current);
    setPhase('verifying');
    setMessage('');
    let result: EmailAuthResult;
    try { result = await verify(value); } catch { result = {ok: false, reason: 'unknown'}; }
    if (result.ok) {
      setPhase('success');
      sound('success');
      celebrateSignIn();
      if (input.current) transition.current = window.setTimeout(onSignedIn, SUCCESS_HOLD_MS);
      return;
    }
    if (!input.current) return;
    setPhase('error');
    setMessage(messageFor(result));
    transition.current = window.setTimeout(() => { setCode(''); setPhase('entering'); input.current?.focus(); }, ERROR_CLEAR_MS);
  }

  function change(raw: string) {
    if (phase === 'verifying' || phase === 'success') return;
    window.clearTimeout(transition.current);
    const digits = raw.replace(/\D/g, '').slice(0, CODE_LENGTH);
    setCode(digits);
    if (phase === 'error') setPhase('entering');
    if (digits.length === CODE_LENGTH) void submit(digits);
  }

  async function sendAgain() {
    if (wait || resending || phase === 'verifying' || phase === 'success') return;
    setResending(true);
    setMessage('');
    const result = await resend().catch((): EmailAuthResult => ({ok: false, reason: 'unknown'}));
    if (!input.current) return;
    setResending(false);
    if (!result.ok) { setMessage(messageFor(result)); return; }
    sound('pop');
    setResendAt(Date.now() + RESEND_SECONDS * 1000);
    setNow(Date.now());
    setCode('');
    input.current?.focus();
  }

  const status = phase === 'verifying' ? 'Signing you in…' : phase === 'success' ? "You're signed in" : '';
  return <form className={'otp-step phase-' + phase} onSubmit={(e: FormEvent) => { e.preventDefault(); void submit(code); }}>
    <div className="otp-badge" aria-hidden="true">
      {phase === 'success'
        ? <svg className="otp-done" viewBox="0 0 52 52"><circle cx="26" cy="26" r="24" pathLength="1"/><path d="M15 27l7 7 15-16" pathLength="1"/></svg>
        : <span className="otp-mail"><Icon as={Mail} size={22}/><i/></span>}
    </div>
    <p className="signin-sent">{phase === 'success'
      ? <strong className="otp-welcome">You're signed in</strong>
      : <>We sent a 6-digit code and a sign-in link to <strong>{email}</strong>. Use either one.</>}</p>

    <label className="otp-field">
      <span className="field-label">Sign-in code</span>
      <span className="otp-cells" onClick={() => input.current?.focus()}>
        {/* No maxLength: a pasted "12 34 56" must reach change(), which keeps the first six digits. */}
        <input ref={input} name="code" value={code} onChange={e => change(e.target.value)} inputMode="numeric" autoComplete="one-time-code"
          enterKeyHint="go" aria-invalid={phase === 'error'} readOnly={resending || phase === 'verifying' || phase === 'success'} data-autofocus/>
        {Array.from({length: CODE_LENGTH}, (_, i) => {
          const digit = code[i] ?? '';
          const active = phase === 'entering' && i === Math.min(code.length, CODE_LENGTH - 1) && code.length < CODE_LENGTH;
          return <span key={i} aria-hidden="true" style={{'--i': i} as CSSProperties}
            className={'otp-cell' + (digit ? ' filled' : '') + (active ? ' active' : '')}>{digit && <b key={digit + i}>{digit}</b>}</span>;
        })}
      </span>
    </label>

    <p className="visually-hidden" role="status">{status}</p>
    {message && <p role="alert" className="field-error otp-message">{message}</p>}
    <button className="button primary block otp-submit" disabled={resending || phase === 'verifying' || phase === 'success' || code.length !== CODE_LENGTH}>
      {phase === 'verifying' ? 'Signing in…' : phase === 'success' ? 'Signed in' : 'Sign in'}
    </button>
    <div className="otp-links">
      <button type="button" className="button ghost" disabled={wait > 0 || resending || phase === 'verifying' || phase === 'success'} onClick={() => void sendAgain()}>
        {resending ? 'Sending…' : wait > 0 ? <>Resend code in <span className="otp-timer">{Math.floor(wait / 60)}:{String(wait % 60).padStart(2, '0')}</span></> : 'Resend code'}
      </button>
      <button type="button" className="button ghost" disabled={resending || phase === 'verifying' || phase === 'success'} onClick={onDifferentEmail}>Use a different email</button>
    </div>
  </form>;
}
