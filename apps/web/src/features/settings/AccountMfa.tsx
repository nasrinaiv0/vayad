import {useEffect, useState} from 'react';
import type {Factor, User} from '@supabase/supabase-js';
import {Dialog} from '../../components/ui/Dialog';
import {ErrorState} from '../../components/ui/primitives';
import {workspace} from '../../utils/supabase/client';
import {SignInPrompt} from '../../components/ui/SignInPrompt';
import {PanelSkeleton} from '../../components/ui/Skeletons';
import {AuthenticatorSetup, type Setup} from './AuthenticatorSetup';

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
  if (failed) return <ErrorState message="Your authenticators couldn’t be loaded. Nothing has changed." onRetry={() => setAttempt(n => n + 1)}/>;
  if (!data) return <PanelSkeleton label="Checking your authenticators" rows={2}/>;

  async function enroll() {
    if (!workspace || busy || !data?.ready) return;
    setBusy(true);
    setMessage('');
    try {
      const {data: factor, error} = await workspace.auth.mfa.enroll({factorType: 'totp', issuer: 'Vayad'});
      if (error) setMessage('Setup didn’t start. Try again, or write to support.');
      else setSetup({factorId: factor.id, key: factor.totp.secret, image: factor.totp.qr_code, uri: factor.totp.uri});
    } catch { setMessage('Vayad couldn’t reach the sign-in service. Try again.'); }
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
        setMessage('Authenticator added. You need it the next time you sign in.');
      }
    } catch { setMessage('Vayad couldn’t reach the sign-in service. Try again.'); }
    finally { setBusy(false); }
  }

  async function unenroll(factorId: string, abandoned: boolean) {
    if (!workspace || busy) return;
    setBusy(true);
    setMessage('');
    try {
      const {error} = await workspace.auth.mfa.unenroll({factorId});
      if (error) setMessage('Not removed. Sign in again, then retry.');
      else {
        setSetup(null);
        setAttempt(n => n + 1);
        setMessage(abandoned ? 'Setup cancelled.' : 'Authenticator removed.');
      }
    } catch { setMessage('Vayad couldn’t reach the sign-in service. Try again.'); }
    finally { setBusy(false); setRemove(null); }
  }

  return <section className="card panel-card" aria-label="Authenticator apps">
    {setup ? <AuthenticatorSetup setup={setup} busy={busy} onVerify={verify} onCancel={() => void unenroll(setup.factorId, true)}/> : <>
      <p>With this on, signing in also needs a code from an app on your phone. Someone who gets into your email still can’t open your account.</p>
      {data.factors.length > 0 && <ul className="authenticators">{data.factors.map((factor, index) => <li key={factor.id}>
        <p><strong>{factor.friendly_name || `Authenticator ${index + 1}`}</strong><small>{factor.status === 'verified' ? 'On' : 'Not finished'}</small></p>
        <div><button type="button" className="button secondary" disabled={busy} onClick={() => setRemove(factor)}>
          {factor.status === 'verified' ? 'Remove authenticator' : 'Discard this setup'}</button></div>
      </li>)}</ul>}
      {data.ready ? <div><button type="button" className="button primary" disabled={busy} onClick={() => void enroll()}>Add authenticator</button></div>
        : <p className="fine-print">Two-factor setup isn’t available right now. Try again later.</p>}
    </>}
    <p role="status" className="field-hint">{message}</p>
    <Dialog open={remove !== null} onClose={() => setRemove(null)} title={remove?.status === 'unverified' ? 'Discard this setup?' : 'Remove this authenticator?'} size="sm" busy={busy}
      description={remove?.status === 'verified' ? 'After this, your email code, Apple or Google sign-in is enough to open your account.' : 'Nothing changes for your account.'}>
      <div className="button-row stretch"><button type="button" className="button secondary" disabled={busy} data-autofocus onClick={() => setRemove(null)}>Keep it</button>
        <button type="button" className="button danger" disabled={busy} onClick={() => {
          if (remove) void unenroll(remove.id, remove.status === 'unverified');
        }}>Remove</button></div>
    </Dialog>
  </section>;
}
