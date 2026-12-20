import {FoxChase} from '../../components/ui/FoxChase';
import {use, useLayoutEffect, useState} from 'react';
import {Pause, Play} from 'lucide-react';
import {BrandMark} from '../../components/ui/BrandMark';
import {SignInForm} from '../account/AccountDialog';
import {privateStorageConfigured, signInRedirect} from '../account/privateWorkspace';
import {dismissSignInNotice, pendingSignInNotice} from '../account/signInReturn';
import {navigate} from '../../lib/router';
import {useKeyboardInset} from '../../lib/useKeyboardInset';
import {Welcome} from './Welcome';
import './landing.css';

export function Landing({signIn = false}: {signIn?: boolean}) {
  return signIn ? <SignInPage/> : <Welcome/>;
}

function SignInPage() {
  const deleting = location.hash === '#settings/delete';
  const [busy, setBusy] = useState(false);
  const [paused, setPaused] = useState(false);
  // The auth gate already waits for this single startup promise. Include
  // the notice in the first layout instead of moving the form after paint.
  const result = use(signInRedirect);
  const [notice, setNotice] = useState(() => pendingSignInNotice(result));
  useLayoutEffect(() => { if (notice) dismissSignInNotice(); }, [notice]);
  useKeyboardInset();
  return <div className="arrival access" data-paused={paused}>
    <div className="access-light" aria-hidden="true"/>
    <section className="access-main">
      <div className="access-panel">
        <button className="access-brand" type="button" aria-label="Vayad home" disabled={busy}
          onClick={() => navigate({view:'start'})}><BrandMark size={30}/>Vayad</button>
        <button className="icon-button access-motion" aria-label={paused ? 'Play background' : 'Pause background'}
          onClick={() => setPaused(value => !value)}>{paused ? <Play size={16}/> : <Pause size={16}/>}</button>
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
          {privateStorageConfigured ? <SignInForm busy={busy} setBusy={active => { if (active) setNotice(''); setBusy(active); }} existingOnly={deleting}
            onExit={() => navigate(deleting ? {view:'settings',section:'delete'} : {view:'home'}, {replace:true})} onBack={null}/>
            : <p role="status">Sign-in is unavailable. You can still create a local invoice from Vayad home.</p>}
          {deleting && <a className="field-hint" href="/delete-account">Other ways to request deletion</a>}
        </div>
      </div>
    </section>
  </div>;
}
