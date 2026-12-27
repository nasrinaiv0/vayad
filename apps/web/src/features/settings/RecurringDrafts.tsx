import {useEffect, useState, type FormEvent} from 'react';
import type {User} from '@supabase/supabase-js';
import {Dialog} from '../../components/ui/Dialog';
import {EmptyState, ErrorState} from '../../components/ui/primitives';
import {SearchPicker} from '../../components/ui/SearchPicker';
import {isObject} from '../../lib/api';
import {addDays} from '../../lib/draft';
import {formatDate, formatDecimal, formatInstant, instantParts} from '../../lib/format';
import {useWorkspaceData} from '../../lib/workspace';
import {workspace} from '../../utils/supabase/client';
import {useSavedDrafts, type SavedDraft} from '../account/privateWorkspace';
import {ZONES} from '../automation/zones';
import {useScheduleSources, type ScheduleSource} from './scheduleSources';
import {SignInPrompt} from '../../components/ui/SignInPrompt';
import {PanelSkeleton} from '../../components/ui/Skeletons';

const CADENCES = {daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly'};
// The shared loader refetches earlier pages. Bound automatic lookups and leave older pages on demand.
const AUTO_SOURCE_PAGES = 4;
/** The database takes a first day up to two years ahead. */
const LONGEST_WAIT_DAYS = 731;
const zones = ZONES.map(zone => ({code: zone, name: zone.replaceAll('_', ' ')}));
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

function describeDraft(draft?: SavedDraft | ScheduleSource) {
  if (!draft) return 'Saved invoice';
  if (draft.summary) return [draft.summary.number, draft.summary.client, formatDecimal(draft.currency, draft.summary.total)].filter(Boolean).join(' · ');
  if (!('items' in draft)) return 'Saved invoice';
  return `${draft.currency} · ${new Date(draft.created_at).toLocaleString()} · ${draft.items.length} ${draft.items.length === 1 ? 'line' : 'lines'}`;
}

/** The day in the schedule's own zone, written like every other date. The job has no hour of its own. */
const formatRunDay = (instant: string, timeZone: string) => formatDate(instantParts(instant, timeZone).date);

export function RecurringDraftHistory({user, onSignIn}: {user: User | null; onSignIn: () => void}) {
  const owner = user?.id;
  const [runs, setRuns] = useState<DraftRun[] | 'error' | null>(null);
  const [attempt, setAttempt] = useState(0);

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

  if (!user || !workspace) return <SignInPrompt title="Sign in to see your automation history" onSignIn={onSignIn} available={workspace !== null}>
    Invoices that your schedules make are listed here, newest first.</SignInPrompt>;
  if (runs === 'error') return <ErrorState message="Your automation history couldn’t be loaded." onRetry={() => { setRuns(null); setAttempt(n => n + 1); }}/>;
  if (!runs) return <PanelSkeleton label="Loading your automation history"/>;
  return <section className="card panel-card" aria-label="Automation history">
    {runs.length ? <><p className="fine-print">Your 30 newest recurring invoices. Open them from Invoices.</p>
      <ol className="timeline">{runs.map(run => <li key={run.draft_id}><span className="timeline-dot" aria-hidden="true"/>
        <span className="timeline-body"><strong>Invoice ready to check</strong><small>{formatInstant(run.generated_at, run.timezone)} · {run.timezone}</small>
          <small>Scheduled for {formatRunDay(run.scheduled_at, run.timezone)}</small></span></li>)}</ol></> : <EmptyState small title="No recurring invoices yet">Invoices your schedules make are listed here.</EmptyState>}
  </section>;
}

export function RecurringDrafts({user, recurringSourceId, onSignIn}: {
  user: User | null; recurringSourceId?: string | undefined; onSignIn: () => void;
}) {
  const {capabilities} = useWorkspaceData();
  const completeEnabled = capabilities?.complete_drafts_configured === true;
  const [pages, setPages] = useState(1);
  const drafts = useSavedDrafts(capabilities ? user : null, 0, completeEnabled, pages);
  const [state, setState] = useState<{rules: Rule[]; active: boolean} | 'error' | null>(null);
  // A manual choice, including clearing the field, always takes precedence over the editor.
  const [choice, setChoice] = useState<string | null>(null);
  const [cadence, setCadence] = useState<Cadence>('monthly');
  const [date, setDate] = useState('');
  const [zone, setZone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [removeRule, setRemoveRule] = useState<Rule | null>(null);
  const owner = user?.id;
  const today = instantParts(new Date().toISOString(), zone).date;
  const saved = drafts.status === 'ready' ? drafts.rows : [];
  const rules = state && state !== 'error' ? state.rules : null;
  const elsewhere = useScheduleSources(owner, drafts.status === 'ready' ? (rules ?? []).map(rule => rule.source_draft_id).filter(id => !saved.some(draft => draft.id === id)) : []);
  const editorScheduled = rules?.some(rule => rule.source_draft_id === recurringSourceId);
  const missingSource = completeEnabled && !!rules && choice === null && !!recurringSourceId && !editorScheduled &&
    drafts.status === 'ready' && !saved.some(draft => draft.id === recurringSourceId);

  useEffect(() => {
    if (missingSource && drafts.status === 'ready' && drafts.hasMore) {
      setPages(n => n < AUTO_SOURCE_PAGES ? Math.min(n * 2, AUTO_SOURCE_PAGES) : n);
    }
  }, [drafts, missingSource]);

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
    if (!workspace || !eligible.some(draft => draft.id === selected) || busy) return;
    setBusy(true);
    setMessage('');
    try {
      const {error} = await workspace.from('recurring_draft_rules').insert({
        source_draft_id: selected, cadence, start_date: date, timezone: zone,
      });
      if (error) setMessage(error.code === '23505' ? 'This invoice already has a schedule.' : error.code === '22023'
        ? 'Check the time zone and choose a start date from today through the next two years.' : 'Could not save the schedule.');
      else {
        setChoice('');
        setMessage('Schedule saved.');
        setAttempt(n => n + 1);
      }
    } catch { setMessage('Could not reach the service. Check your schedules before retrying.'); }
    finally { setBusy(false); }
  }

  async function mutate(rule: Rule, remove = false) {
    if (!workspace || busy || (!remove && !rule.enabled && !completeEnabled)) return;
    setBusy(true);
    setMessage('');
    try {
      const change = remove ? workspace.from('recurring_draft_rules').delete()
        : workspace.from('recurring_draft_rules').update({enabled: !rule.enabled});
      const {data, error} = await change.eq('id', rule.id).eq('enabled', rule.enabled).select('id').maybeSingle();
      setMessage(error || !data ? 'The schedule could not be changed. Check its current status.'
        : remove ? 'Schedule removed.' : rule.enabled ? 'Schedule paused.' : 'Schedule resumed.');
      setAttempt(n => n + 1);
    } catch { setMessage('Could not reach the service. Check your schedules before retrying.'); }
    finally { setBusy(false); setRemoveRule(null); }
  }

  if (!user || !workspace) return <SignInPrompt title="Sign in to repeat an invoice" onSignIn={onSignIn} available={workspace !== null}>
    Vayad copies a saved invoice on the days you choose. You check it and send it yourself.</SignInPrompt>;
  if (state === 'error') return <ErrorState message="Your schedules couldn’t be loaded." onRetry={() => { setState(null); setAttempt(n => n + 1); }}/>;
  if (!state) return <PanelSkeleton label="Loading schedules" rows={3}/>;
  const eligible = saved.filter(draft => completeEnabled && draft.complete && !state.rules.some(rule => rule.source_draft_id === draft.id));
  const source = eligible.find(draft => draft.id === (choice ?? recurringSourceId));
  const selected = source?.id ?? '';
  let sourceHint = '';
  if (completeEnabled && recurringSourceId && choice === null && !source && drafts.status === 'ready') {
    if (editorScheduled) sourceHint = 'The invoice you came from already has a schedule. See Saved schedules below.';
    else if (missingSource && drafts.hasMore) sourceHint = pages < AUTO_SOURCE_PAGES
      ? 'Looking for your invoice…' : 'Load older invoices to find the one you came from.';
    else sourceHint = 'The invoice you came from isn’t available. Check that you saved its latest version.';
  }

  return <>
    <section className="card panel-card" aria-label="Repeat an invoice">
      <p>Vayad copies a saved invoice with new dates. You check it and send it yourself.</p>
      <p className="fine-print">{state.active ? 'Schedules are running.' : 'Schedules are waiting. They run as soon as the service is back.'}</p>
      {sourceHint && <p role="status">{sourceHint}</p>}
      {!completeEnabled ? <p>New schedules aren’t available right now. You can pause or remove the ones you have.</p>
        : eligible.length ? <form className="panel-card" onSubmit={event => void create(event)}>
        <label className="field"><span className="field-label">Invoice to repeat</span><select required value={selected} disabled={busy} onChange={event => setChoice(event.target.value)}>
          <option value="">Choose a saved invoice</option>
          {eligible.map(draft => <option key={draft.id} value={draft.id}>{describeDraft(draft)}</option>)}
        </select></label>
        {source && selected === recurringSourceId && <p className="field-hint">The invoice you came from.</p>}
        <label className="field"><span className="field-label">Repeats</span><select value={cadence} onChange={event => setCadence(event.target.value as Cadence)}>
          {(Object.keys(CADENCES) as Cadence[]).map(option => <option value={option} key={option}>{CADENCES[option]}</option>)}
        </select></label>
        <label className="field"><span className="field-label">First run date</span><input type="date" value={date} required min={today} max={addDays(today, LONGEST_WAIT_DAYS)} onChange={event => setDate(event.target.value)}/></label>
        <SearchPicker label="Time zone" value={zone} options={zones} codes={false} placeholder="Search time zones" disabled={busy} onChange={setZone}/>
        <p className="fine-print">Each copy is made during its day in this time zone. After an outage, Vayad makes one copy to catch up.</p>
        <div><button type="submit" className="button primary" disabled={busy || !selected}>Save schedule</button></div>
      </form> : !sourceHint && <p>{drafts.status === 'loading' ? 'Loading your invoices…' : drafts.status === 'error'
        ? 'Your invoices couldn’t be loaded.' : 'Save an invoice that has no schedule yet. Then you can repeat it here.'}</p>}
    {drafts.status === 'ready' && drafts.hasMore && <div><button type="button" className="button secondary" onClick={() => setPages(n => n + 1)}>Load older invoices</button></div>}
    </section>
    <section className="card panel-card" aria-label="Saved schedules">
      <h2>Saved schedules</h2>
      {state.rules.length ? <ul className="panel-stack">{state.rules.map(rule => <li key={rule.id} className="panel-card">
        <p><strong>{CADENCES[rule.cadence]}</strong> · {describeDraft(saved.find(draft => draft.id === rule.source_draft_id) ?? elsewhere.get(rule.source_draft_id))}<br/>
          <small>{!rule.enabled ? 'Paused' : `${state.active ? 'Next run' : 'Due'} ${formatRunDay(rule.next_run_at, rule.timezone)} · ${rule.timezone}`}</small></p>
        {rule.last_generated_at && <p className="fine-print">Last copy made {formatRunDay(rule.last_generated_at, rule.timezone)}.</p>}
        <div className="button-row"><button type="button" className="button secondary" disabled={busy || (!rule.enabled && !completeEnabled)} onClick={() => void mutate(rule)}>{rule.enabled ? 'Pause' : 'Resume'}</button>
          <button type="button" className="button secondary" disabled={busy} onClick={() => setRemoveRule(rule)}>Remove</button></div>
      </li>)}</ul> : <EmptyState small title="No saved schedules yet"/>}
      <p role="status" className="field-hint">{message}</p>
    </section>
    <Dialog open={removeRule !== null} onClose={() => setRemoveRule(null)} busy={busy} title="Remove this schedule?" size="sm"
      description="This stops future copies. Invoices already made stay in Invoices.">
      <div className="button-row stretch"><button type="button" className="button secondary" disabled={busy} onClick={() => setRemoveRule(null)}>Keep schedule</button>
        <button type="button" className="button danger" disabled={busy} onClick={() => { if (removeRule) void mutate(removeRule, true); }}>Remove</button></div>
    </Dialog>
  </>;
}
