import {useEffect, useState} from 'react';
import type {Factor, User} from '@supabase/supabase-js';
import {Dialog} from '../../components/ui/Dialog';
import {ErrorState} from '../../components/ui/primitives';
import {AuthenticatorCode} from '../account/AuthenticatorChallenge';
import {workspace} from '../../utils/supabase/client';
import {SignInPrompt} from '../../components/ui/SignInPrompt';
import {PanelSkeleton} from '../../components/ui/Skeletons';

type Setup = {factorId: string; key: string};

export function AccountMfa({user, onSignIn}: {user: User | null; onSignIn: () => void}) {
  const [data, setData] = useState<{ready: boolean; factors: Factor[]} | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [remove, setRemove] = useState<Factor | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const userId = user?.id;

  useEffect(() => {
    if (!workspace || !userId) return;
    const controller = new AbortController();
    setFailed(false);
    void Promise.all([workspace.rpc('account_assurance_ok').abortSignal(controller.signal), workspace.auth.mfa.listFactors()])
      .then(([assurance, factors]) => {
        if (controller.signal.aborted) return;
        if (factors.error) setFailed(true);
        else setData({ready: !assurance.error && assurance.data === true, factors: factors.data.all.filter(factor => factor.factor_type === 'totp')});
      }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [userId, attempt]);

  if (!user || !workspace) return <SignInPrompt title="Sign in to manage two-factor authentication" onSignIn={onSignIn} available={workspace !== null}>
    Add an authenticator app so a code from your phone is needed too, even if someone gets into your email.</SignInPrompt>;
  if (failed) return <ErrorState message="Your authenticators could not be loaded." onRetry={() => setAttempt(n => n + 1)}/>;
  if (!data) return <PanelSkeleton label="Checking your authenticators" rows={2}/>;

  async function enroll() {
    if (!workspace || busy || !data?.ready) return;
    setBusy(true);
    setMessage('');
    try {
      const {data: factor, error} = await workspace.auth.mfa.enroll({factorType: 'totp', issuer: 'Vayad'});
      if (error) setMessage('Could not start authenticator setup. Try again or contact support.');
      else setSetup({factorId: factor.id, key: factor.totp.secret});
    } catch { setMessage('The sign-in service could not be reached. Try again.'); }
    finally { setBusy(false); }
  }

  async function verify(code: string) {
    if (!workspace || !setup || busy) return;
    setBusy(true);
    setMessage('');
    try {
      const {error} = await workspace.auth.mfa.challengeAndVerify({factorId: setup.factorId, code});
      if (error) setMessage('Could not verify that code. Check your authenticator and try again.');
      else {
        setSetup(null);
        setAttempt(n => n + 1);
        setMessage('Authenticator added. Keep it available for your next sign-in.');
      }
    } catch { setMessage('The sign-in service could not be reached. Try again.'); }
    finally { setBusy(false); }
  }

  async function unenroll(factorId: string, abandoned: boolean) {
    if (!workspace || busy) return;
    setBusy(true);
    setMessage('');
    try {
      const {error} = await workspace.auth.mfa.unenroll({factorId});
      if (error) setMessage('Could not remove this authenticator. Sign in again and retry.');
      else {
        setSetup(null);
        setAttempt(n => n + 1);
        setMessage(abandoned ? 'Setup cancelled.' : 'Authenticator removed.');
      }
    } catch { setMessage('The sign-in service could not be reached. Try again.'); }
    finally { setBusy(false); setRemove(null); }
  }

  return <section className="card panel-card" aria-label="Authenticator apps">
    {setup ? <>
      <h2>Set up your authenticator</h2>
      <p>In your authenticator app, add a time-based account named Vayad and enter this setup key. Keep the key private.</p>
      <code className="authenticator-key">{setup.key}</code>
      <AuthenticatorCode busy={busy} onVerify={verify}/>
      <div><button type="button" className="button secondary" disabled={busy} onClick={() => void unenroll(setup.factorId, true)}>Cancel setup</button></div>
    </> : <>
      <p>An authenticator app adds a one-time code to sign-in and protects your private workspace.</p>
      {data.factors.length > 0 && <ul className="panel-stack">{data.factors.map((factor, index) => <li key={factor.id} className="panel-card">
        <p><strong>{factor.friendly_name || `Authenticator ${index + 1}`}</strong> · {factor.status === 'verified' ? 'Verified' : 'Setup incomplete'}</p>
        <div><button type="button" className="button secondary" disabled={busy} onClick={() => setRemove(factor)}>
          {factor.status === 'verified' ? 'Remove authenticator' : 'Discard incomplete setup'}</button></div>
      </li>)}</ul>}
      {data.ready ? <div><button type="button" className="button primary" disabled={busy} onClick={() => void enroll()}>Add authenticator</button></div>
        : <p className="fine-print">New enrollments are unavailable until workspace protection can be verified.</p>}
    </>}
    <p role="status" className="field-hint">{message}</p>
    <Dialog open={remove !== null} onClose={() => setRemove(null)} title="Remove this authenticator?" size="sm" busy={busy}
      description={remove?.status === 'verified' ? 'Removing your last verified authenticator allows password-only sign-in again.' : 'This discards the incomplete setup.'}>
      <div className="button-row stretch"><button type="button" className="button secondary" disabled={busy} onClick={() => setRemove(null)}>Keep it</button>
        <button type="button" className="button danger" disabled={busy} onClick={() => {
          if (remove) void unenroll(remove.id, remove.status === 'unverified');
        }}>Remove</button></div>
    </Dialog>
  </section>;
}
