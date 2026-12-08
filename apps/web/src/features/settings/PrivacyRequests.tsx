import {useEffect, useState} from 'react';
import type {User} from '@supabase/supabase-js';
import {Dialog} from '../../components/ui/Dialog';
import {ErrorState} from '../../components/ui/primitives';
import {isObject} from '../../lib/api';
import {formatDate} from '../../lib/format';
import {workspace} from '../../utils/supabase/client';
import {PanelSkeleton} from '../../components/ui/Skeletons';
import {SessionPrompt} from '../../components/ui/SessionPrompt';
import {useSessionHealth} from '../account/privateWorkspace';

const KINDS = {access: 'Access my data', rectification: 'Correct my data', erasure: 'Erase or block my data', account_deletion: 'Delete my account'};
const STATUSES = {received: 'Received', in_review: 'In review', completed: 'Completed', closed: 'Closed', cancelled: 'Cancelled'};
type Kind = keyof typeof KINDS;
/** A deletion request is never shown as a deletion until the review has completed it. */
const statusLabel = (row: {kind: Kind; status: keyof typeof STATUSES}) => row.kind === 'account_deletion'
  ? {received: 'Request received · not deleted', in_review: 'In review · not deleted', completed: 'Deletion completed', closed: 'Closed · not deleted', cancelled: 'Cancelled · not deleted'}[row.status]
  : STATUSES[row.status];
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

export function PrivacyRequests({user, deletionOnly = false, onSignIn}: {
  user: User | null; deletionOnly?: boolean; onSignIn: () => void;
}) {
  const [data, setData] = useState<{available: boolean; rows: RecordSummary[]} | null>(null);
  const [failed, setFailed] = useState(false);
  const health = useSessionHealth(user?.id, failed);
  // A closed intake can also mean this session went stale: ask the auth provider before saying "closed".
  const intakeHealth = useSessionHealth(user?.id, data?.available === false);
  const [attempt, setAttempt] = useState(0);
  const [kind, setKind] = useState<Kind>(deletionOnly ? 'account_deletion' : 'access');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const userId = user?.id;

  useEffect(() => {
    if (!workspace || !userId) return;
    const controller = new AbortController();
    const rows = workspace.from('privacy_requests').select('id,kind,status,created_at')
      .order('created_at', {ascending: false}).order('id').limit(30);
    const query = deletionOnly ? rows.eq('kind', 'account_deletion') : rows;
    setFailed(false);
    void Promise.all([workspace.rpc('privacy_intake_available').abortSignal(controller.signal), query.abortSignal(controller.signal)])
      .then(([available, listed]) => {
        if (controller.signal.aborted) return;
        if (available.error || listed.error || typeof available.data !== 'boolean' || !listed.data?.every(isRequest)) setFailed(true);
        else setData({available: available.data, rows: listed.data});
      }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [userId, deletionOnly, attempt]);

  async function update(id?: string) {
    if (!workspace || busy) return;
    setBusy(true);
    setMessage('');
    try {
      if (id) {
        const {data: cancelled, error} = await workspace.from('privacy_requests').update({status: 'cancelled'})
          .eq('id', id).eq('status', 'received').select('id').maybeSingle();
        setMessage(!error && cancelled ? 'Request cancelled.' : 'The request could not be cancelled. Check its current status.');
      } else {
        const {error} = await workspace.from('privacy_requests').insert({kind});
        setMessage(error?.code === '23505' ? 'A request of this type is already open.' : error ? 'The request could not be submitted.' : kind === 'account_deletion'
          ? 'Deletion request received. Your account stays active until the review is complete.' : 'Your request was received. Check its progress here.');
      }
      setAttempt(n => n + 1);
    } catch {
      setMessage('Could not reach the service. Check the current status before retrying.');
    } finally {
      setConfirm(false);
      setBusy(false);
    }
  }

  if (!user) return <section className="card panel-card"><p>Sign in to manage requests for your account.</p>
    {workspace && <div><button type="button" className="button secondary" onClick={onSignIn}>Sign in</button></div>}</section>;
  if (!workspace) return <p className="card panel-card">Account services are unavailable in this build.</p>;
  if (failed && health !== 'ok') return <SessionPrompt health={health} onSignIn={onSignIn}/>;
  if (failed) return <ErrorState message="Privacy request status could not be checked." onRetry={() => setAttempt(n => n + 1)}/>;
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
    </form> : intakeHealth !== 'ok' ? <SessionPrompt health={intakeHealth} onSignIn={onSignIn}/>
      : <p className="fine-print">The privacy request service is currently closed to new requests.</p>}
    <h2>Recent requests</h2>
    {data.rows.length ? <ul className="panel-stack">{data.rows.map(row => <li key={row.id} className="panel-card">
      <p><strong>{KINDS[row.kind]}</strong> · {statusLabel(row)}<br/><small>Requested {formatDate(row.created_at.slice(0, 10))}</small></p>
      {row.status === 'received' && <div><button type="button" className="button secondary" disabled={busy} onClick={() => void update(row.id)}>Cancel request</button></div>}
    </li>)}</ul> : <p className="fine-print">No requests yet.</p>}
    <p role="status" className="field-hint">{message}</p>
    <Dialog open={confirm} onClose={() => setConfirm(false)} busy={busy} title="Submit this request?" size="sm" description={KINDS[kind]}>
      <div className="button-row stretch"><button type="button" className="button secondary" disabled={busy} onClick={() => setConfirm(false)}>Go back</button>
        <button type="button" className="button primary" disabled={busy} onClick={() => void update()}>Confirm request</button></div>
    </Dialog>
  </section>;
}
