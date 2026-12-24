import {useEffect, useState} from 'react';
import type {User} from '@supabase/supabase-js';
import {Dialog} from '../../components/ui/Dialog';
import {EmptyState, ErrorState} from '../../components/ui/primitives';
import {assertPersonalSession} from '../../lib/personalRecords';
import {isObject} from '../../lib/api';
import {formatDate} from '../../lib/format';
import {workspace} from '../../utils/supabase/client';
import {SignInPrompt} from '../../components/ui/SignInPrompt';
import {signOut} from '../account/privateWorkspace';
import {PanelSkeleton} from '../../components/ui/Skeletons';

const KINDS = {access: 'Access my data', rectification: 'Correct my data', erasure: 'Erase or block my data', account_deletion: 'Delete my account'};
const STATUSES = {received: 'Received', in_review: 'In review', completed: 'Completed', closed: 'Closed', cancelled: 'Cancelled'};
type Kind = keyof typeof KINDS;
interface RecordSummary {
  id: string;
  kind: Kind;
  status: keyof typeof STATUSES;
  created_at: string;
}

function isRequest(value: unknown): value is RecordSummary {
  return isObject(value) && typeof value.id === 'string' && typeof value.kind === 'string' && Object.hasOwn(KINDS, value.kind) &&
    typeof value.status === 'string' && Object.hasOwn(STATUSES, value.status) && typeof value.created_at === 'string' &&
    Number.isFinite(Date.parse(value.created_at));
}

export function DeletionPage({user}: {user: User}) {
  const [failed, setFailed] = useState(false);
  const logout = async () => {
    if (!await signOut().catch(() => false)) setFailed(true);
  };
  return <main className="content full-screen">
    <div className="deletion-review panel-stack">
      <h1>Delete account</h1>
      <p>Signed in as <strong>{user.email}</strong></p>
      <PrivacyRequests user={user} deletionOnly onSignIn={() => void logout()}/>
      <a className="button secondary" href="/delete-account">Back to deletion details</a>
      <p className="fine-print">Logging out removes this account’s draft, contacts and business details from this device. Save a copy first.</p>
      <button type="button" className="button ghost" onClick={() => void logout()}>Log out</button>
      {failed && <p role="alert">We couldn’t log you out. Check your connection and try again.</p>}
    </div>
  </main>;
}

export function PrivacyRequests({user, deletionOnly = false, onSignIn}: {
  user: User | null; deletionOnly?: boolean; onSignIn: () => void;
}) {
  const [data, setData] = useState<{available: boolean; rows: RecordSummary[]} | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [kind, setKind] = useState<Kind>(deletionOnly ? 'account_deletion' : 'access');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const userId = user?.id;

  useEffect(() => {
    if (!workspace || !userId) return;
    const controller = new AbortController();
    const client = workspace;
    setData(null);
    setFailed(false);
    void (async () => {
      const token = await assertPersonalSession(userId, controller.signal);
      const rows = client.from('privacy_requests').select('id,kind,status,created_at')
        .setHeader('Authorization', 'Bearer ' + token)
        .order('created_at', {ascending: false}).order('id').limit(30);
      const query = deletionOnly ? rows.eq('kind', 'account_deletion') : rows;
      const [available, listed] = await Promise.all([
        client.rpc('privacy_intake_available').setHeader('Authorization', 'Bearer ' + token).abortSignal(controller.signal),
        query.abortSignal(controller.signal),
      ]);
      await assertPersonalSession(userId, controller.signal);
      if (available.error || listed.error || typeof available.data !== 'boolean' || !listed.data?.every(isRequest)) setFailed(true);
      else setData({available: available.data, rows: listed.data});
    })().catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [userId, deletionOnly, attempt]);

  async function update(id?: string) {
    if (!workspace || !userId || busy || (!id && !data?.available)) return;
    setBusy(true);
    setMessage('');
    try {
      const token = await assertPersonalSession(userId,new AbortController().signal);
      if (id) {
        const {data: cancelled, error} = await workspace.from('privacy_requests').update({status: 'cancelled'})
          .setHeader('Authorization', 'Bearer ' + token).eq('id', id).eq('status', 'received').select('id').maybeSingle();
        setMessage(!error && cancelled ? 'Request cancelled.' : 'The request could not be cancelled. Check its current status.');
      } else {
        const {error} = await workspace.from('privacy_requests').insert({kind}).setHeader('Authorization', 'Bearer ' + token);
        setMessage(error?.code === '23505' ? 'A request of this type is already open.' : error ? 'The request could not be submitted.' : 'Your request was received. Check its progress here.');
      }
      setAttempt(n => n + 1);
    } catch {
      setMessage('Could not reach the service. Check the current status before retrying.');
    } finally {
      setConfirm(false);
      setBusy(false);
    }
  }

  if (!user) return deletionOnly
    ? <SignInPrompt title="Sign in to delete your account" onSignIn={onSignIn} available={workspace !== null}>
      A deletion request starts a review. Your account stays active until the review is complete.</SignInPrompt>
    : <SignInPrompt title="Sign in to manage privacy requests" onSignIn={onSignIn} available={workspace !== null}>
      Ask for a copy of your data, a correction or erasure, and follow each request here.</SignInPrompt>;
  if (!workspace) return <p className="card panel-card">Account services are unavailable in this build.</p>;
  if (failed) return <div className="panel-stack">
    <ErrorState message="Privacy request status could not be checked." onRetry={() => setAttempt(n => n + 1)}/>
    <a href="mailto:support@nasrinai.com">Contact NasrinAI for help</a>
  </div>;
  if (!data) return <PanelSkeleton label="Checking privacy requests" rows={3}/>;
  return <section className="card panel-card" aria-label="Privacy requests">
    <p>{deletionOnly ? 'A deletion request starts a review. Your account stays active until the review is complete.' : 'Use this form to request access, correction, or erasure. An authorized privacy reviewer can see your request.'}</p>
    {data.available ? <form className="panel-card" onSubmit={event => { event.preventDefault(); setConfirm(true); }}>
      {!deletionOnly && <label className="field"><span className="field-label">Request type</span>
        <select value={kind} onChange={event => setKind(event.target.value as Kind)}>
          <option value="access">{KINDS.access}</option><option value="rectification">{KINDS.rectification}</option><option value="erasure">{KINDS.erasure}</option>
        </select></label>}
      <div><button type="submit" className={deletionOnly ? 'button danger' : 'button primary'} disabled={busy || data.rows.some(row => row.kind === kind && (row.status === 'received' || row.status === 'in_review'))}>
        {deletionOnly ? 'Request account deletion' : 'Submit privacy request'}</button></div>
    </form> : <p className="fine-print">The privacy request service is currently closed to new requests.</p>}
    {deletionOnly && <p className="fine-print">Deletion covers your account and eligible personal records. Business records and legal holds may require retention. Manage any subscription separately. <a href="/delete-account">Deletion details</a></p>}
    {!data.available && <a href="mailto:support@nasrinai.com">Contact NasrinAI for help</a>}
    <h2>Recent requests</h2>
    {data.rows.length ? <ul className="panel-stack">{data.rows.map(row => <li key={row.id} className="panel-card">
      <p><strong>{KINDS[row.kind]}</strong> · {STATUSES[row.status]}<br/><small>{formatDate(row.created_at.slice(0, 10))}</small></p>
      {row.status === 'received' && <div><button type="button" className="button secondary" disabled={busy} onClick={() => void update(row.id)}>Cancel request</button></div>}
    </li>)}</ul> : <EmptyState small title="No requests yet"/>}
    <p role="status" className="field-hint">{message}</p>
    <Dialog open={confirm} onClose={() => setConfirm(false)} busy={busy} title="Submit this request?" size="sm" description={KINDS[kind]}>
      <div className="button-row stretch"><button type="button" className="button secondary" disabled={busy} onClick={() => setConfirm(false)}>Go back</button>
        <button type="button" className="button primary" disabled={busy} onClick={() => void update()}>Confirm request</button></div>
    </Dialog>
  </section>;
}
