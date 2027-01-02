import {StoreBilling} from '../premium/StoreBilling';
import {useEffect, useState} from 'react';
import type {User} from '@supabase/supabase-js';
import {changeDeletion, type Suspended} from '../account/recovery';
import {endSignIn} from '../account/privateWorkspace';
import {AppleStep} from './AppleStep';
import {usesApple} from './AccountDeletion';
import {EmailUs} from './RequestStatus';
import './privacyRequests.css';

export default function RecoveryPage({user,status}:{user:User; status:Suspended}) {
  const [busy,setBusy] = useState(false);
  const [failed,setFailed] = useState(false);
  const pending = status.status === 'pending';
  const deadline = new Date(status.deadline);
  useEffect(() => {
    if (!pending) return;
    const remaining = Date.parse(status.deadline) - Date.now();
    if (remaining <= 0) return;
    const timer = setTimeout(()=>location.reload(), Math.min(remaining + 100,2147483647));
    return ()=>clearTimeout(timer);
  },[pending,status.deadline]);
  async function act(restore:boolean) {
    setBusy(true);
    setFailed(false);
    try {
      if (restore) await changeDeletion(user.id,status.request);
      else if (!await endSignIn()) setFailed(true);
    } catch { setFailed(true); }
    finally { setBusy(false); }
  }
  return <main className="content full-screen">
    <div className="deletion-review panel-stack">
      <h1>{pending ? 'Account scheduled for deletion' : 'Recovery period ended'}</h1>
      <p>Signed in as <strong>{user.email}</strong></p>
      <section className="card panel-card">
        <h2>{pending ? 'Reactivate before' : 'Recovery ended on'}</h2>
        <time dateTime={status.deadline}>{deadline.toLocaleString(undefined,{dateStyle:'long',timeStyle:'long'})}</time>
        {pending ? <p>Your workspace and reminders are paused. Signing in alone won’t cancel deletion.</p>
          : <p>You can no longer reactivate this account. Deletion may still be in progress.</p>}
        {status.canReactivate ? <button className="button primary" disabled={busy} onClick={()=>void act(true)}>Reactivate account</button>
          : pending && <p>Log out and sign in again to reactivate your account.</p>}
      </section>
      {pending && usesApple(user) && <AppleStep owner={user.id} request={status.request}/>}
      <p>Manage any subscription separately in the App Store or Google Play. <EmailUs>Contact privacy support</EmailUs></p>
      <StoreBilling/>
      {failed && <p role="alert">We couldn’t confirm the change. Check your connection and try again.</p>}
      <button className="button secondary" disabled={busy} onClick={()=>void act(false)}>Log out</button>
    </div>
  </main>;
}
