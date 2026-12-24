import {Dialog} from '../../components/ui/Dialog';
import {resetSavedSignIn, useVaultBlocked} from '../../utils/android';
import {FoxChase} from '../../components/ui/FoxChase';
import {use, useLayoutEffect, useState} from 'react';
import {BrandMark} from '../../components/ui/BrandMark';
import {SignInForm} from '../account/AccountDialog';
import {privateStorageConfigured, signInRedirect} from '../account/privateWorkspace';
import {dismissSignInNotice, pendingSignInNotice} from '../account/signInReturn';
import {navigate} from '../../lib/router';
import {useKeyboardInset} from '../../lib/useKeyboardInset';
import {FilmGate} from '../film/FilmGate';
import {Welcome} from './Welcome';
import './landing.css';

export function Landing({signIn = false, rejected = false}: {signIn?: boolean; rejected?: boolean}) {
  return signIn ? <SignInPage rejected={rejected}/> : <FilmGate><Welcome/></FilmGate>;
}

function SignInPage({rejected}: {rejected: boolean}) {
  const vaultBlocked = useVaultBlocked();
  const deleting = location.hash === '#settings/delete';
  const [busy, setBusy] = useState(false);
  // The auth gate already waits for this single startup promise. Include
  // the notice in the first layout instead of moving the form after paint.
  const result = use(signInRedirect);
  const [notice, setNotice] = useState(() => rejected
    ? 'We couldn’t verify that account. Sign in again.'
    : pendingSignInNotice(result));
  useLayoutEffect(() => { if (notice) dismissSignInNotice(); }, [notice]);
  useKeyboardInset();
  return <div className="arrival access">
    <div className="access-light" aria-hidden="true"/>
    <section className="access-main">
      <div className="access-panel">
        <button className="access-brand" type="button" aria-label="Vayad home" disabled={busy}
          onClick={() => navigate({view:'start'})}><BrandMark size={36}/>Vayad</button>
        <div className="access-art" aria-hidden="true">
          <div className="access-sky">
            <svg className="access-flight" viewBox="0 0 400 340" fill="none">
              <path className="flight-trail" d="M8 164Q17 85 100 87C174 87 175 20 134 30S114 99 197 96Q262 94 305 50" stroke="currentColor" strokeLinecap="round" strokeDasharray="3 7" strokeWidth="2"/>
              <path fill="currentColor" d="M66 175q1 14 13 15-12 1-13 16-2-15-14-16 12-1 14-15m268-60q1 19 17 20-16 1-17 19-2-18-17-19 15-1 17-20m-16 44q1 9 8 10-7 1-8 9-1-8-8-9 7-1 8-10"/>
            </svg>
            <FoxChase moment="hero" className="access-aries"/>
          </div>
        </div>
        <div className="access-form">
          <h1>{deleting ? 'Verify your account' : 'Sign in to Vayad'}</h1>
          {notice && <p role="alert" className="access-notice">{notice}</p>}
          {vaultBlocked ? <StorageRecovery/> : privateStorageConfigured ? <SignInForm busy={busy} setBusy={active => { if (active) setNotice(''); setBusy(active); }} existingOnly={deleting}
            onExit={() => navigate(deleting ? {view:'settings',section:'delete'} : {view:'home'}, {replace:true})} onBack={null}/>
            : <>
              <p role="status">Sign-in is unavailable. Your invoices stay locked until we can verify your account.</p>
              <button className="button secondary block" type="button" onClick={() => location.reload()}>Try again</button>
            </>}
          {deleting && <a className="field-hint" href="/delete-account">Other ways to request deletion</a>}
        </div>
      </div>
    </section>
  </div>;
}

function StorageRecovery() {
  const [confirm,setConfirm] = useState(false);
  const [resetting,setResetting] = useState(false);
  const [failed,setFailed] = useState(false);
  async function reset() {
    setResetting(true);
    try {
      await resetSavedSignIn();
      location.reload();
    } catch {
      setFailed(true);
      setConfirm(false);
      setResetting(false);
    }
  }
  return <>
    <p role="alert" className="access-notice">{failed
      ? 'We couldn’t reset secure storage. Unlock your device and try again.'
      : 'Vayad couldn’t open secure storage. Unlock your device and try again.'}</p>
    <button type="button" className="button primary block" onClick={()=>location.reload()}>Try again</button>
    <button type="button" className="button secondary block" onClick={()=>setConfirm(true)}>Reset saved sign-in</button>
    <Dialog title="Reset saved sign-in?" open={confirm} busy={resetting} size="sm" onClose={()=>setConfirm(false)}
      description="This removes the saved sign-in on this device. Your account stays intact. You’ll need a new email code.">
      <div className="button-row stretch">
        <button className="button secondary" type="button" disabled={resetting} onClick={()=>setConfirm(false)}>Cancel</button>
        <button className="button danger" type="button" disabled={resetting} onClick={()=>void reset()}>Reset</button>
      </div>
    </Dialog>
  </>;
}
