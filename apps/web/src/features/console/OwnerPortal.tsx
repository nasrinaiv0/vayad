import {lazy, Suspense, useCallback, useEffect, useRef, useState} from 'react';
import type {Factor} from '@supabase/supabase-js';
import {LockKeyhole, LogOut, ShieldCheck} from 'lucide-react';
import {BrandMark} from '../../components/ui/BrandMark';
import {workspace} from '../../utils/supabase/client';
import {assertPersonalSession} from '../../lib/personalRecords';
import {useApplyPreferences} from '../../lib/preferences';
import {AuthenticatorCode} from '../account/AuthenticatorChallenge';
import {endSignIn, useWorkspaceIdentity} from '../account/privateWorkspace';
import {consoleEntry, readAccess} from './consoleData';

const Dashboard = lazy(() => import('./OwnerConsole'));

function Login() {
  const [method,setMethod] = useState<'password'|'email'|'verify'>('password');
  const [email,setEmail] = useState('');
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);

  async function submit(form:HTMLFormElement) {
    if (busy || !workspace) return;
    setBusy(true);
    setError('');
    const input = new FormData(form);
    const address = email.trim();
    try {
      const response = method === 'password'
        ? await workspace.auth.signInWithPassword({email:address,password:String(input.get('password'))})
        : method === 'email'
        ? await workspace.auth.signInWithOtp({email:address,options:{shouldCreateUser:false}})
        : await workspace.auth.verifyOtp({email:address,token:String(input.get('token')),type:'email'});
      if (response.error) throw response.error;
      if (method === 'email') setMethod('verify');
    } catch {
      setError('Couldn’t sign in. Check your details and try again.');
    } finally { setBusy(false); }
  }

  return <>
    <h1>Owner sign-in</h1>
    <p>{method === 'verify' ? 'Enter the code from your email. Your authenticator comes next.' :
      'Use your developer account. An authenticator code is required to open the console.'}</p>
    <form className="form-stack" onSubmit={e=>{e.preventDefault();void submit(e.currentTarget);}}>
      <label className="field"><span className="field-label">Email address</span>
        <input required type="email" autoComplete="username" value={email} autoCapitalize="none" spellCheck={false}
          disabled={busy || method === 'verify'} onChange={e=>setEmail(e.target.value)}/></label>
      {method === 'password' && <label className="field"><span className="field-label">Password</span>
        <input type="password" name="password" required autoComplete="current-password" disabled={busy}/></label>}
      {method === 'verify' && <label className="field"><span className="field-label">Email code</span>
        <input inputMode="numeric" name="token" required pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" disabled={busy}/></label>}
      {error && <p role="alert">{error}</p>}
      <button className="button primary" disabled={busy}>{busy?'Please wait…':method==='email'?'Email me a code':'Continue'}</button>
      <button type="button" className="button ghost" disabled={busy} onClick={()=>{
        setError('');setMethod(method==='password'?'email':'password');
      }}>{method==='password'?'Use an email code':'Use a password'}</button>
    </form>
  </>;
}

type Gate = 'loading'|'factor'|'denied'|'enroll'|'failed';
function OwnerSession({owner, lock}: {owner:string; lock:()=>void}) {
  const [stage,setStage] = useState<Gate>('loading');
  const [factors,setFactors] = useState<Factor[]>([]);
  const [selected,setSelected] = useState('');
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [opened,setOpened] = useState(false);
  const accepted = useRef('');
  const lifetime = useRef<AbortController | null>(null);

  useEffect(()=>{
    const request = new AbortController();
    lifetime.current=request;
    const {signal}=request;
    async function load() {
      if (!workspace) throw new Error();
      await assertPersonalSession(owner,signal);
      const result = await workspace.auth.mfa.listFactors();
      signal.throwIfAborted();
      if (result.error) throw result.error;
      const active = result.data.totp.filter(f=>f.status==='verified');
      if (!active.length) {
        const access = await readAccess(owner,signal);
        if (!signal.aborted) setStage(access==='none'?'denied':'enroll');
        return;
      }
      setFactors(active);
      setSelected(active[0]!.id);
      setStage('factor');
    }
    void load().catch(()=>{if (!signal.aborted) setStage('failed');});
    return ()=>request.abort();
  },[owner]);

  async function verify(code:string) {
    const signal=lifetime.current?.signal;
    if (!workspace || busy || !selected || !signal || signal.aborted) return;
    setBusy(true); setError('');
    try {
      const {error,data}=await workspace.auth.mfa.challengeAndVerify({factorId:selected,code});
      if (error || data.user.id!==owner || !data.access_token) throw new Error();
      // A cached AAL2 session never opens this page. Bind the fresh challenge to this account
      // and require the server's active-session and console-owner checks before mounting any tools.
      if (await assertPersonalSession(owner,signal)!==data.access_token) throw new Error();
      const allowed=await consoleEntry(owner,signal);
      signal.throwIfAborted();
      if (!allowed) setStage('denied');
      else { accepted.current=data.access_token; setOpened(true); }
    } catch {
      if (!signal.aborted) setError('Couldn’t verify this code. Try the current code from your authenticator.');
    } finally { if (!signal.aborted) setBusy(false); }
  }

  useEffect(()=>{
    if (!opened || !workspace) return;
    const controller=new AbortController();
    const expires=Date.now()+15*60_000;
    let checking=false;
    const check=async()=>{
      if (Date.now()>=expires) return lock();
      if (checking) return;
      checking=true;
      try {
        if (!await consoleEntry(owner,controller.signal) && !controller.signal.aborted) lock();
      } catch { if (!controller.signal.aborted) lock(); }
      finally { checking=false; }
    };
    const refresh=window.setInterval(()=>void check(),60_000);
    const timeout=window.setTimeout(lock,15*60_000);
    const sub=workspace.auth.onAuthStateChange((event,session)=>{
      if (event==='SIGNED_OUT' || event==='TOKEN_REFRESHED' || event==='USER_UPDATED' ||
          session?.user.id!==owner || session.access_token!==accepted.current) lock();
    });
    window.addEventListener('pagehide',lock);
    window.addEventListener('focus',check);
    return ()=>{
      controller.abort();
      sub.data.subscription.unsubscribe();
      window.clearInterval(refresh);
      window.clearTimeout(timeout);
      window.removeEventListener('pagehide',lock);
      window.removeEventListener('focus',check);
    };
  },[opened,owner,lock]);

  if (opened) return <Suspense fallback={<p role="status">Opening console…</p>}><Dashboard owner={owner} lock={lock}/></Suspense>;
  return <div className="owner-gate">
    <ShieldCheck size={34} aria-hidden="true"/>
    {stage==='loading' && <p role="status">Checking sign-in…</p>}
    {stage==='denied' && <><h1>This page isn’t available</h1><p>Only an authorized Vayad owner can open this console.</p></>}
    {stage==='enroll' && <><h1>Set up your authenticator</h1><p>Pair an authenticator in Vayad’s security settings, then return here.</p>
      <button className="button primary" onClick={()=>location.assign('/#settings/mfa')}>Set it up</button></>}
    {stage==='failed' && <><h1>We couldn’t verify access</h1><button className="button primary" onClick={lock}>Try again</button></>}
    {stage==='factor' && <>
      <h1>Verify with MFA</h1>
      <p>Enter the current six-digit code from your authenticator to open the owner console.</p>
      {factors.length>1 && <label className="field">Authenticator
        <select value={selected} onChange={e=>setSelected(e.target.value)} disabled={busy}>
          {factors.map((f,i)=><option key={f.id} value={f.id}>{f.friendly_name || 'Authenticator '+(i+1)}</option>)}
        </select></label>}
      <AuthenticatorCode busy={busy} onVerify={verify}/>
      {error && <p role="alert">{error}</p>}
    </>}
  </div>;
}

export function OwnerPortal() {
  useApplyPreferences();
  const {resolved,user,challengeFor,unavailable}=useWorkspaceIdentity('/owner');
  const owner=user?.id ?? challengeFor;
  const [generation,reset]=useState(0);
  const lock=useCallback(()=>reset(n=>n+1),[]);
  const [leaving,setLeaving]=useState(false);
  const [failure,setFailure]=useState(false);
  async function leave() {
    setLeaving(true); setFailure(false); lock();
    try { if (!await endSignIn()) setFailure(true); }
    catch { setFailure(true); }
    finally { setLeaving(false); }
  }
  return <main className="owner-site">
    <header className="owner-head">
      <a href="/" className="owner-brand"><BrandMark size={32}/>Vayad</a>
      <span>Owner console</span>
      {(owner || unavailable) && <button className="button ghost" disabled={leaving} onClick={()=>void leave()}><LogOut size={17}/>Sign out</button>}
    </header>
    {failure && <p role="alert">Sign-out failed. The console is locked. Try again.</p>}
    {!workspace || unavailable ? <div className="owner-gate"><h1>Sign-in unavailable</h1><p>Check your connection and try again.</p>
      <button className="button secondary" onClick={()=>location.reload()}>Retry</button></div> :
      !resolved || leaving ? <p className="owner-gate" role="status">Checking sign-in…</p> :
      owner ? <OwnerSession key={owner+'-'+generation} owner={owner} lock={lock}/> :
        <div className="owner-gate"><LockKeyhole size={32} aria-hidden="true"/><Login/></div>}
  </main>;
}
