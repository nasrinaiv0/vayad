import {useEffect, useState, type FormEvent} from 'react';
import type {User} from '@supabase/supabase-js';
import {Dialog} from '../../components/ui/Dialog';
import {ErrorState} from '../../components/ui/primitives';
import {isObject} from '../../lib/api';
import {workspace} from '../../utils/supabase/client';
import {privateStorageConfigured, useSavedDrafts, useSessionHealth, type SavedDraft} from '../account/privateWorkspace';
import {SessionPrompt} from '../../components/ui/SessionPrompt';
import {useWorkspaceData} from '../../lib/workspace';
import {PanelSkeleton} from '../../components/ui/Skeletons';

const CADENCES = {daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly'};
type Cadence = keyof typeof CADENCES;
const COLUMNS = 'id,source_draft_id,cadence,timezone,next_run_at,last_generated_at,enabled';
type Rule = {id: string; source_draft_id: string; cadence: Cadence; timezone: string;
  next_run_at: string; last_generated_at: string | null; enabled: boolean};
type DraftRun = {draft_id: string; timezone: string; scheduled_at: string; generated_at: string};

const isInstant = (value: unknown): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value));
function isRule(value: unknown): value is Rule {
  return isObject(value) && typeof value.id === 'string' && typeof value.source_draft_id === 'string' &&
    typeof value.cadence === 'string' && Object.hasOwn(CADENCES, value.cadence) && typeof value.timezone === 'string' &&
    isInstant(value.next_run_at) && (value.last_generated_at === null || isInstant(value.last_generated_at)) &&
    typeof value.enabled === 'boolean';
}

function isDraftRun(value: unknown): value is DraftRun {
  return isObject(value) && typeof value.draft_id === 'string' && typeof value.timezone === 'string' &&
    isInstant(value.scheduled_at) && isInstant(value.generated_at);
}

function describeDraft(draft?: SavedDraft) {
  if (!draft) return 'Saved draft';
  return `${draft.currency} · ${new Date(draft.created_at).toLocaleString()} · ${draft.items.length} line(s)`;
}

function formatRunDate(instant: string, timeZone: string) {
  const date = new Date(instant);
  try {
    return new Intl.DateTimeFormat('en-GB', {dateStyle: 'medium', timeStyle: 'short', timeZone}).format(date);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return date.toISOString();
  }
}

export function RecurringDraftHistory({user, onSignIn}: {user: User | null; onSignIn: () => void}) {
  const owner = user?.id;
  const [runs, setRuns] = useState<DraftRun[] | 'error' | null>(null);
  const [attempt, setAttempt] = useState(0);
  const historyHealth = useSessionHealth(owner, runs === 'error');

  useEffect(() => {
    if (!workspace || !owner) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const {data, error} = await workspace.from('recurring_draft_runs').select('draft_id,timezone,scheduled_at,generated_at')
          .eq('owner_id', owner).order('generated_at', {ascending: false}).order('draft_id').limit(30).abortSignal(controller.signal);
        if (!controller.signal.aborted) setRuns(!error && data?.every(isDraftRun) ? data : 'error');
      } catch { if (!controller.signal.aborted) setRuns('error'); }
    })();
    return () => controller.abort();
  }, [owner, attempt]);

  if (!user || !workspace) return <section className="card panel-card"><p>Sign in to see your recurring draft history.</p>
    {workspace && <div><button type="button" className="button secondary" onClick={onSignIn}>Sign in</button></div>}</section>;
  if (runs === 'error' && historyHealth !== 'ok') return <SessionPrompt health={historyHealth} onSignIn={onSignIn}/>;
  if (runs === 'error') return <ErrorState message="Recurring draft history could not be loaded." onRetry={() => { setRuns(null); setAttempt(n => n + 1); }}/>;
  if (!runs) return <PanelSkeleton label="Loading recurring draft history"/>;
  return <section className="card panel-card" aria-label="Recurring draft history">
    {runs.length ? <><p className="fine-print">Your 30 most recent recurring drafts are listed here. Review them in Invoices.</p>
      <ol className="timeline">{runs.map(run => <li key={run.draft_id}><span className="timeline-dot" aria-hidden="true"/>
        <span className="timeline-body"><strong>Recurring draft created</strong><small>{formatRunDate(run.generated_at, run.timezone)} · {run.timezone}</small>
          <small>Scheduled for {formatRunDate(run.scheduled_at, run.timezone)}</small></span></li>)}</ol></> : <p>No recurring drafts have been created yet.</p>}
  </section>;
}

export function RecurringDrafts({user, onSignIn}: {user: User | null; onSignIn: () => void}) {
  const drafts = useSavedDrafts(user);
  const [state, setState] = useState<{rules: Rule[]; active: boolean} | 'error' | null>(null);
  const [selected, setSelected] = useState('');
  const [cadence, setCadence] = useState<Cadence>('monthly');
  const [date, setDate] = useState('');
  const [zone, setZone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [cancelRule, setCancelRule] = useState<Rule | null>(null);
  const owner = user?.id;
  const health = useSessionHealth(owner, state === 'error');
  const {capabilities} = useWorkspaceData();
  const completeDrafts = privateStorageConfigured && capabilities?.complete_drafts_configured === true;
  // With complete drafts on, only drafts that have a complete snapshot can be scheduled.
  const [complete, setComplete] = useState<ReadonlySet<string> | 'error' | null>(null);
  useEffect(() => {
    if (!workspace || !owner || !completeDrafts) return undefined;
    const controller = new AbortController();
    void workspace.from('invoice_draft_snapshots').select('draft_id').eq('owner_id', owner).limit(500).abortSignal(controller.signal)
      .then(({data, error}) => {
        if (controller.signal.aborted) return;
        setComplete(error || !Array.isArray(data) ? 'error' : new Set(data.flatMap(row => isObject(row) && typeof row.draft_id === 'string' ? [row.draft_id] : [])));
      });
    return () => controller.abort();
  }, [owner, completeDrafts, attempt]);

  useEffect(() => {
    if (!workspace || !owner) return;
    const controller = new AbortController();
    void Promise.all([
      workspace.from('recurring_draft_rules').select(COLUMNS).eq('owner_id', owner).order('created_at', {ascending: false})
        .limit(100).abortSignal(controller.signal),
      workspace.rpc('recurring_drafts_worker_available').abortSignal(controller.signal),
    ]).then(([list, heartbeat]) => {
      if (controller.signal.aborted) return;
      setState(list.error || heartbeat.error || !list.data?.every(isRule) || typeof heartbeat.data !== 'boolean'
        ? 'error' : {rules: list.data, active: heartbeat.data});
    }).catch(() => { if (!controller.signal.aborted) setState('error'); });
    return () => controller.abort();
  }, [owner, attempt]);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!workspace || !selected || busy) return;
    setBusy(true);
    setMessage('');
    try {
      const {error} = await workspace.from('recurring_draft_rules').insert({
        source_draft_id: selected, cadence, start_date: date, timezone: zone.trim(),
      });
      if (error) setMessage(error.code === '23505' ? 'This draft already has a schedule.' : error.code === '22023'
        ? 'Check the time zone and choose a start date from today through the next two years.' : 'Could not save the schedule.');
      else {
        setSelected('');
        setMessage('Schedule saved.');
        setAttempt(n => n + 1);
      }
    } catch { setMessage('Could not reach the service. Check your schedules before retrying.'); }
    finally { setBusy(false); }
  }

  async function mutate(rule: Rule, cancel = false) {
    if (!workspace || busy) return;
    setBusy(true);
    setMessage('');
    try {
      const change = cancel ? workspace.from('recurring_draft_rules').delete()
        : workspace.from('recurring_draft_rules').update({enabled: !rule.enabled});
      const {data, error} = await change.eq('id', rule.id).eq('enabled', rule.enabled).select('id').maybeSingle();
      setMessage(error || !data ? 'The schedule could not be changed. Check its current status.'
        : cancel ? 'Schedule cancelled.' : rule.enabled ? 'Schedule paused.' : 'Schedule resumed.');
      setAttempt(n => n + 1);
    } catch { setMessage('Could not reach the service. Check your schedules before retrying.'); }
    finally { setBusy(false); setCancelRule(null); }
  }

  if (!user || !workspace) return <section className="card panel-card"><p>Sign in to schedule copies of your saved personal drafts.</p>
    {workspace && <div><button type="button" className="button secondary" onClick={onSignIn}>Sign in</button></div>}</section>;
  if (state === 'error' && health !== 'ok') return <SessionPrompt health={health} onSignIn={onSignIn}/>;
  if (state === 'error') return <ErrorState message="Recurring draft schedules could not be loaded." onRetry={() => { setState(null); setAttempt(n => n + 1); }}/>;
  if (!state) return <PanelSkeleton label="Loading schedules" rows={3}/>;
  const saved = drafts.status === 'ready' ? drafts.rows : [];
  const unscheduled = saved.filter(draft => !state.rules.some(rule => rule.source_draft_id === draft.id));
  // Legacy drafts (no complete snapshot) are never offered for scheduling once complete drafts are on.
  const eligible = !completeDrafts ? unscheduled : complete instanceof Set ? unscheduled.filter(draft => complete.has(draft.id)) : [];
  const hiddenLegacy = completeDrafts && complete instanceof Set && unscheduled.length > eligible.length;

  return <>
    <section className="card panel-card" aria-label="Schedule copies of a draft">
      <p>Copy a saved personal draft on a schedule. Vayad saves the currency, quantities, and prices for your review.</p>
      <p className="fine-print">{state.active ? 'Draft runner is available.' : 'Draft runner is offline. Saved schedules will wait until it returns.'}</p>
      {eligible.length ? <form className="panel-card" onSubmit={event => void create(event)}>
        <label className="field"><span className="field-label">Source draft</span><select required value={selected} onChange={event => setSelected(event.target.value)}>
          <option value="">Choose a saved draft</option>
          {eligible.map(draft => <option key={draft.id} value={draft.id}>{describeDraft(draft)}</option>)}
        </select></label>
        <label className="field"><span className="field-label">Repeats</span><select value={cadence} onChange={event => setCadence(event.target.value as Cadence)}>
          {(Object.keys(CADENCES) as Cadence[]).map(option => <option value={option} key={option}>{CADENCES[option]}</option>)}
        </select></label>
        <label className="field"><span className="field-label">First run date</span><input type="date" value={date} required onChange={event => setDate(event.target.value)}/></label>
        <label className="field"><span className="field-label">Time zone</span><input value={zone} required maxLength={64} onChange={event => setZone(event.target.value)}/></label>
        <p className="fine-print">Runs after midnight in the selected time zone. After an outage, Vayad creates one catch-up draft per schedule.</p>
        <div><button type="submit" className="button primary" disabled={busy}>Save schedule</button></div>
      </form> : <p>{drafts.status === 'loading' || (completeDrafts && complete === null) ? 'Loading saved drafts…' : drafts.status === 'error' || complete === 'error'
        ? 'Saved drafts could not be loaded.' : 'Save an unscheduled personal draft to the cloud in Invoices to create a new schedule.'}</p>}
      {hiddenLegacy && <p className="fine-print">Drafts saved before complete drafts can’t be scheduled. Open one in Invoices and save it to the cloud first.</p>}
    </section>
    <section className="card panel-card" aria-label="Saved schedules">
      <h2>Saved schedules</h2>
      {state.rules.length ? <ul className="panel-stack">{state.rules.map(rule => <li key={rule.id} className="panel-card">
        <p><strong>{CADENCES[rule.cadence]}</strong> · {describeDraft(saved.find(draft => draft.id === rule.source_draft_id))}<br/>
          <small>{!rule.enabled ? 'Paused' : `${state.active ? 'Next run' : 'Due'} ${formatRunDate(rule.next_run_at, rule.timezone)} · ${rule.timezone}`}</small></p>
        {rule.last_generated_at && <p className="fine-print">Last draft created {formatRunDate(rule.last_generated_at, rule.timezone)}.</p>}
        <div className="button-row"><button type="button" className="button secondary" disabled={busy} onClick={() => void mutate(rule)}>{rule.enabled ? 'Pause' : 'Resume'}</button>
          <button type="button" className="button secondary" disabled={busy} onClick={() => setCancelRule(rule)}>Cancel schedule</button></div>
      </li>)}</ul> : <p className="fine-print">No saved schedules yet.</p>}
      <p role="status" className="field-hint">{message}</p>
    </section>
    <Dialog open={cancelRule !== null} onClose={() => setCancelRule(null)} busy={busy} title="Cancel this schedule?" size="sm"
      description="This stops future copies. Drafts already created will stay in Invoices.">
      <div className="button-row stretch"><button type="button" className="button secondary" disabled={busy} onClick={() => setCancelRule(null)}>Keep schedule</button>
        <button type="button" className="button danger" disabled={busy} onClick={() => { if (cancelRule) void mutate(cancelRule, true); }}>Cancel schedule</button></div>
    </Dialog>
  </>;
}
