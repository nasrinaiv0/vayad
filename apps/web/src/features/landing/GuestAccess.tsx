import {useLayoutEffect, useRef, useState} from 'react';
import {Crown} from 'lucide-react';
import {Dialog} from '../../components/ui/Dialog';
import {workspace, sessionRecordPresent} from '../../utils/supabase/client';
import {useKeyboardInset} from '../../lib/useKeyboardInset';
import type {components} from '../../schema';
import './guest.css';

export function GuestAccess({skip}: {skip: () => void}) {
  useKeyboardInset();
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => pending.current?.abort(), []);
  async function enter() {
    if (pending.current || sessionRecordPresent()) return;
    const request = new AbortController();
    pending.current = request;
    setBusy(true);
    setError('');
    try {
      const answer = await fetch('/api/v1/guest/entry', {
        method:'POST', redirect:'error', credentials:'omit', cache:'no-store', mode:'same-origin',
        headers:{'Content-Type':'application/json'}, body:JSON.stringify({email:email.trim()}),
        signal:AbortSignal.any([request.signal, AbortSignal.timeout(15000)]),
      });
      if (answer.status === 403) {
        setError('Check your invitation email or choose Not now.');
        return;
      }
      if (!answer.ok || !workspace) throw new Error();
      const data: components['schemas']['GuestSession'] = await answer.json();
      if (!data.access_token || !data.refresh_token || !data.user?.id ||
          !(Date.parse(data.valid_until) > Date.now()) || sessionRecordPresent()) throw new Error();
      request.signal.throwIfAborted();
      if (history.state?.vayadGuest !== 'choice') return;
      const result = await workspace.auth.setSession({access_token:data.access_token, refresh_token:data.refresh_token});
      if (result.error || result.data.user?.id !== data.user.id) throw new Error();
    } catch {
      if (!request.signal.aborted) setError('Review access is unavailable. Try again or choose Not now.');
    } finally {
      pending.current = null;
      if (!request.signal.aborted) setBusy(false);
    }
  }
  return <Dialog open title="Guest access" size="sm" busy={busy} onClose={()=>history.back()}>
    <form className="guest-access form-stack" onSubmit={event=>{event.preventDefault(); void enter();}}>
      <div className="guest-benefit"><Crown size={22} aria-hidden="true"/><strong>One year of Premium</strong></div>
      <p>Invited to review Vayad? Enter the admin email to open a shared test workspace. Use sample details only.</p>
      <label className="field"><span className="field-label">Admin email</span>
        <input type="email" required autoComplete="off" autoCapitalize="none" spellCheck={false}
          placeholder="name@example.com" maxLength={254} disabled={busy} value={email}
          onChange={e=>{setEmail(e.target.value);setError('');}}/>
      </label>
      {error && <p className="field-error" role="alert">{error}</p>}
      <button type="submit" className="button primary" disabled={busy || !email.trim()}>{busy?'Opening…':'Open review workspace'}</button>
      <button type="button" className="button secondary" disabled={busy} onClick={skip}>Not now</button>
    </form>
  </Dialog>;
}
