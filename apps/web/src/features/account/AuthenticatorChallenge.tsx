import {useEffect, useState} from 'react';
import type {Factor} from '@supabase/supabase-js';
import {workspace} from '../../utils/supabase/client';
import {endSignIn} from './privateWorkspace';
import {PanelSkeleton} from '../../components/ui/Skeletons';

export function AuthenticatorCode({busy, onVerify}: {busy: boolean; onVerify: (code: string) => Promise<void>}) {
  const [code, setCode] = useState('');
  return <form className="panel-card" onSubmit={event => {
    event.preventDefault();
    if (!busy && /^\d{6}$/.test(code)) void onVerify(code);
  }}>
    <label className="field"><span className="field-label">Authenticator code</span>
      <input required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6}
        value={code} onChange={event => setCode(event.target.value.replace(/[^0-9]/g, ''))}/></label>
    <div><button type="submit" className="button primary" disabled={busy || code.length !== 6}>{busy ? 'Verifying…' : 'Verify code'}</button></div>
  </form>;
}

export function AuthenticatorChallenge() {
  const [factors, setFactors] = useState<Factor[] | null>(null);
  const [selected, setSelected] = useState('');
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    if (!workspace) return;
    let active = true;
    setFailed(false);
    void workspace.auth.mfa.listFactors().then(({data, error}) => {
      if (!active) return;
      if (error) setFailed(true);
      else {
        setFactors(data.totp);
        setSelected(data.totp[0]?.id ?? '');
      }
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [retry]);

  async function verify(code: string) {
    if (!workspace || !selected || busy) return;
    setBusy(true);
    setMessage('');
    try {
      const {error} = await workspace.auth.mfa.challengeAndVerify({factorId: selected, code});
      if (error) setMessage('Could not verify that code. Check your authenticator and try again.');
    } catch {
      setMessage('The sign-in service could not be reached. Try again.');
    } finally { setBusy(false); }
  }

  return <main className="view auth-challenge">
    <section className="settings" aria-labelledby="challenge-title">
      <h1 id="challenge-title">Verify your sign-in</h1>
      {failed ? <><p role="alert">Your authenticators could not be loaded.</p>
        <div><button type="button" className="button secondary" onClick={() => setRetry(n => n + 1)}>Try again</button></div></>
        : !factors ? <PanelSkeleton label="Loading your authenticators" rows={2}/> : factors.length ? <>
          <p>Enter a current code from your authenticator app.</p>
          {factors.length > 1 && <label className="field"><span className="field-label">Authenticator</span>
            <select value={selected} disabled={busy} onChange={event => setSelected(event.target.value)}>
              {factors.map((factor, index) => <option key={factor.id} value={factor.id}>{factor.friendly_name || `Authenticator ${index + 1}`}</option>)}
            </select></label>}
          <AuthenticatorCode busy={busy} onVerify={verify}/>
        </> : <p role="alert">No supported authenticator is available for this account. Contact support for account recovery.</p>}
      <div><button type="button" className="button secondary" disabled={busy} onClick={() => {
        setBusy(true);
        void endSignIn().then(ok => { if (!ok) setMessage('Could not sign out. Try again.'); })
          .catch(() => setMessage('Could not sign out. Try again.')).finally(() => setBusy(false));
      }}>Sign out</button></div>
      <p role="status" className="field-hint">{message}</p>
    </section>
  </main>;
}
