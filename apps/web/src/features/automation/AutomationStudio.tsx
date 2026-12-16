import {usePlanRequest} from '../../lib/planRequest';
import {useEffect, useMemo, useRef, useState} from 'react';
import {ACTIONS, ANCHORS, branchLabel, conditionFor, labelFor, presetFor, type Anchor, type RuleInput, type StepModel} from './ruleModel';
import {RuleStep} from './RuleStep';
import './automation.css';
import {addDays, useDraft} from '../../lib/draft';
import {CalendarClock, FlaskConical, Lock, Plus} from 'lucide-react';
import type {components} from '../../schema';
import {Badge, Icon, Segmented, Toggle} from '../../components/ui/primitives';
import {ApiError, isAbort, isArrayOf, isObject, isInt} from '../../lib/api';
import {formatInstant} from '../../lib/format';
import {LoadingRegion, PanelSkeleton, RowsSkeleton} from '../../components/ui/Skeletons';

type Preview = components['schemas']['SchedulePreview'];
type Simulated = components['schemas']['SimulatedStep'];
type Facts = components['schemas']['ScenarioFacts'];
type Policy = NonNullable<RuleInput['policy']>;

export const ZONES = Array.from(new Set(['Asia/Manila', 'Asia/Singapore', 'Asia/Tokyo', 'Australia/Sydney', 'Europe/London', 'America/New_York', 'America/Los_Angeles', 'UTC',
  Intl.DateTimeFormat().resolvedOptions().timeZone, ...(Intl.supportedValuesOf?.('timeZone') ?? [])]));

function facts(core: Pick<Facts, 'payment_status' | 'outstanding_minor' | 'overdue' | 'days_past_due'>, extra: Partial<Facts> = {}): Facts {
  return {disputed: false, extension_requested: false, payment_pending: false, proof_pending: false, recipient_valid: true,
    connection_healthy: true, reply_observed: false, invoice_issued: true, sends_so_far: 0, ...core, ...extra};
}

const SCENARIOS: ReadonlyArray<{value: string; label: string; facts: Facts}> = [
  {value: 'unpaid', label: 'Unpaid', facts: facts({payment_status: 'unpaid', outstanding_minor: 2500000, overdue: false, days_past_due: 0})},
  {value: 'partial', label: 'Partly paid', facts: facts({payment_status: 'partially_paid', outstanding_minor: 1500000, overdue: false, days_past_due: 0})},
  {value: 'paid', label: 'Paid', facts: facts({payment_status: 'paid', outstanding_minor: 0, overdue: false, days_past_due: 0})},
  {value: 'disputed', label: 'Disputed', facts: facts({payment_status: 'unpaid', outstanding_minor: 2500000, overdue: true, days_past_due: 3}, {disputed: true})},
  {value: 'reply', label: 'Replied', facts: facts({payment_status: 'unpaid', outstanding_minor: 2500000, overdue: true, days_past_due: 7}, {reply_observed: true})},
  {value: 'optout', label: 'Opted out', facts: facts({payment_status: 'unpaid', outstanding_minor: 2500000, overdue: false, days_past_due: 0}, {recipient_valid: false})},
];

const action = (name:unknown) => ACTIONS.some(a=>a.value===name);
const validTime = (input:unknown) => typeof input === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(input);
function isRule(v:unknown):v is RuleInput {
  if (!isObject(v) || typeof v.name!=='string' || typeof v.timezone!=='string' ||
      !Array.isArray(v.steps) || !v.steps.length || v.steps.length>12 ||
      (v.policy!==undefined && !isObject(v.policy))) return false;
  try { new Intl.DateTimeFormat('en',{timeZone:v.timezone}); } catch { return false; }
  return v.steps.every(s=>isObject(s) && typeof s.name==='string' && isObject(s.schedule) &&
    ANCHORS.includes(s.schedule.anchor as Anchor) && isInt(s.schedule.offset_days) &&
    s.schedule.offset_days>=-60 && s.schedule.offset_days<=120 && validTime(s.schedule.local_time) &&
    (s.otherwise===undefined || action(s.otherwise)) && s.profile_checkpoint==null &&
    (s.clauses===undefined || (Array.isArray(s.clauses) && s.clauses.length<=6 &&
      s.clauses.every(c=>isObject(c) && isObject(c.when) && action(c.then)))));
}
const isPreview = (v:unknown):v is Preview => isObject(v) && typeof v.digest==='string' &&
  /^[a-f0-9]{64}$/.test(v.digest) && isArrayOf(v.occurrences, (o):o is Preview['occurrences'][number] =>
    isObject(o) && isInt(o.step_index) && typeof o.step_name==='string' && typeof o.note==='string' &&
    typeof o.local==='string' && typeof o.utc==='string' && /(?:Z|\+00:00)$/.test(o.utc) &&
    Date.parse(o.local)===Date.parse(o.utc));
const isSimulation = (v: unknown): v is Simulated[] => isArrayOf(v, (s): s is Simulated =>
  isObject(s) && typeof s.step==='string' && action(s.action) && typeof s.branch==='string' &&
  (s.blocked_by_safety===null || typeof s.blocked_by_safety==='string'));

export function AutomationStudio() {
  const request = usePlanRequest();
  const [rule, setRule] = useState<{name: string; timezone: string; steps: StepModel[]; policy: Policy} | null>(null);
  const [loadError, setLoadError] = useState('');
  const [attempt, retry] = useState(0);
  const key = useRef(1);
  const [expanded,setExpanded] = useState<number | null>(null);

  useEffect(() => {
    if (rule) return;
    setLoadError('');
    const controller = new AbortController();
    request('/api/v1/automation/example-rule', isRule, controller.signal).then(r => {
      if (controller.signal.aborted) return;
      setExpanded(key.current);
      setRule({
        name: r.name, timezone: r.timezone, policy: r.policy ?? {},
      steps: r.steps.map(s => ({key: key.current++, name: s.name, anchor: s.schedule.anchor, offset: s.schedule.offset_days, time: s.schedule.local_time,
        otherwise: s.otherwise ?? 'record_activity', clauses: (s.clauses ?? []).map(c => ({key: key.current++, preset: presetFor(c.when), then: c.then}))})),
      });
    }).catch((e: unknown) => { if (!controller.signal.aborted && !isAbort(e)) setLoadError(e instanceof Error ? e.message : 'Unavailable'); });
    return () => controller.abort();
  }, [attempt,rule,request]);

  const payload = useMemo<RuleInput | null>(() => rule && {
    name: rule.name.trim() || 'Untitled workflow', timezone: rule.timezone, policy: rule.policy,
    steps: rule.steps.map(s => ({name: s.name.trim() || 'Step', otherwise: s.otherwise,
      schedule: {anchor: s.anchor, offset_days: s.offset, local_time: s.time},
      clauses: s.clauses.map(c => ({when: conditionFor(c.preset).condition, then: c.then}))})),
  }, [rule]);

  if (loadError) return <p role="alert">Automation templates are unavailable. <button type="button" className="link-button" onClick={() => retry(n=>n+1)}>Try again</button></p>;
  if (!rule || !payload) return <PanelSkeleton label="Loading automation" rows={5}/>;

  const setStep = (k: number, patch: Partial<StepModel>) => setRule(r => r && {...r, steps: r.steps.map(s => s.key === k ? {...s, ...patch} : s)});
  const setPolicy = (patch: Partial<Policy>) => setRule(r => r && {...r, policy: {...r.policy, ...patch}});

  return <div className="studio">
    <div className="studio-intro">
      <Badge tone="accent">Preview only</Badge>

      <button type="button" className="link-button" onClick={() => {
        const preview = document.getElementById('preview-title');
        preview?.focus({preventScroll: true});
        preview?.scrollIntoView({block: 'start'});
      }}><Icon as={FlaskConical} size={16}/>Test schedule</button>
      <p>Pick a time and what to do. Nothing is sent during a preview.</p>
    </div>
    <div className="field-row rule-identity">
      <label className="field"><span className="field-label">Workflow name</span><input value={rule.name} maxLength={80} onChange={e => setRule({...rule, name: e.target.value})}/></label>
      <label className="field"><span className="field-label">Time zone</span><select value={rule.timezone} onChange={e => setRule({...rule, timezone: e.target.value})}>{ZONES.map(z => <option key={z}>{z}</option>)}</select></label>
    </div>

    <ol className="steps">
      {rule.steps.map((step, index) => <RuleStep key={step.key} step={step} number={index+1}
        expanded={expanded===step.key} toggle={()=>setExpanded(expanded===step.key?null:step.key)}
        change={patch=>setStep(step.key,patch)} nextKey={()=>key.current++}
        remove={rule.steps.length===1?undefined:()=>{
          const steps=rule.steps.filter(s=>s.key!==step.key);
          setRule({...rule,steps});
          setExpanded((steps[index]??steps[index-1])!.key);
        }}/>
      )}
    </ol>
    <button type="button" className="button dashed" disabled={rule.steps.length >= 12} onClick={() => { setExpanded(key.current); setRule({...rule, steps: [...rule.steps, {key: key.current++, name: 'Follow-up', anchor: 'due_date', offset: Math.min(120, (rule.steps.at(-1)?.offset ?? 0) + 7), time: '09:00', clauses: [{key: key.current++, preset: 'unpaid', then: 'send_reminder'}], otherwise: 'record_activity'}]}); }}>
      <Icon as={Plus} size={18}/>Add step</button>

    <details className="card rule-limits">
      <summary className="block-title">Limits and contact details</summary>
      <div className="field-row three">
        <label className="field"><span className="field-label">Maximum emails</span><input type="number" min={1} max={10} value={rule.policy.max_sends ?? 5} onChange={e => setPolicy({max_sends: Math.min(10, Math.max(1, Number(e.target.value) || 1))})}/></label>
        <label className="field"><span className="field-label">Minimum gap (hours)</span><input type="number" min={1} max={336} value={rule.policy.min_spacing_hours ?? 20} onChange={e => setPolicy({min_spacing_hours: Math.min(336, Math.max(1, Number(e.target.value) || 1))})}/></label>
        <label className="field"><span className="field-label">Wait after a missed time (hours)</span><input type="number" min={0} max={72} value={rule.policy.missed_run_grace_hours ?? 6} onChange={e => setPolicy({missed_run_grace_hours: Math.min(72, Math.max(0, Number(e.target.value) || 0))})}/></label>
      </div>
      <ul className="toggle-list">
        <li><span>Business days only</span><Toggle label="Business days only" checked={rule.policy.business_days_only ?? false} onChange={v => setPolicy({business_days_only: v})}/></li>
        <li><span>Quiet hours 21:00–08:00</span><Toggle label="Quiet hours" checked={!!rule.policy.quiet_hours} onChange={v => setPolicy({quiet_hours: v ? {start: '21:00', end: '08:00'} : null})}/></li>
        <li><span>Include my business email</span><Toggle label="Include business email" checked={rule.policy.include_owner_email ?? true} onChange={v => setPolicy({include_owner_email: v})}/></li>
        <li><span>Include my business phone</span><Toggle label="Include business phone" checked={rule.policy.include_owner_phone ?? false} onChange={v => setPolicy({include_owner_phone: v})}/></li>
        <li><span>Include secure payment link and QR</span><Toggle label="Include payment link" checked={rule.policy.include_payment_link ?? true} onChange={v => setPolicy({include_payment_link: v})}/></li>
        <li><span>Thank the client when paid</span><Toggle label="Payment acknowledgment" checked={rule.policy.acknowledge_payment ?? false} onChange={v => setPolicy({acknowledge_payment: v})}/></li>
      </ul>
    </details>

    <SchedulePreview rule={payload}/>
    <Simulation includeReplies rule={payload}/>

    <div className="card gate">
      <Icon as={Lock} size={18}/>
      <div><strong>Approve &amp; enable</strong><p>Live sending is unavailable. Clients won’t receive messages from this preview.</p></div>
      <button type="button" className="button primary" disabled>Approve &amp; enable</button>
    </div>
  </div>;
}

export function SchedulePreview({rule, titleId = 'preview-title'}: {rule: RuleInput; titleId?:string}) {
  const {draft} = useDraft();
  const request = usePlanRequest();
  const [retry, tryAgain]=useState(0);
  const [approval,setApproval] = useState(()=>new Date().toISOString().slice(0,16));
  const [issue, setIssue] = useState(draft.issueDate);
  const [due, setDue] = useState(() => addDays(draft.issueDate,draft.termsDays));
  const [state, setState] = useState<{status: 'loading'} | {status: 'error'; message: string} | {status: 'ready'; preview: Preview}>({status: 'loading'});
  const body = JSON.stringify(rule);
  useEffect(() => {
    const controller = new AbortController();
    if (due < issue) {
      setState({status:'error', message:'Due date must be on or after the issue date.'});
      return;
    }
    setState({status: 'loading'});
    const timer = window.setTimeout(() => {
      request('/api/v1/automation/preview', isPreview, controller.signal, {
        rule: JSON.parse(body) as unknown, issue_date: issue, due_date: due, approved_at: approval + ':00Z',
      })
        .then(preview => { if (!controller.signal.aborted) setState({status: 'ready', preview}); })
        .catch((e: unknown) => { if (!isAbort(e) && !controller.signal.aborted) setState({status: 'error', message: e instanceof ApiError && e.status === 422 ? (e.message === 'Invalid draft input' ? 'Check the steps: some values are out of range.' : e.message) : 'Preview unavailable'}); });
    }, 350);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [body, issue, due, request, approval, retry]);
  return <section className="card" aria-labelledby={titleId} aria-busy={state.status === 'loading'}>
    <div className="section-header"><h3 id={titleId} tabIndex={-1}><Icon as={CalendarClock} size={18}/>Schedule preview</h3>{state.status === 'ready' && <span className="mono muted-note">v{state.preview.digest.slice(0, 8)}</span>}</div>
    <div className="field-row two">
      <label className="field"><span className="field-label">Issue date</span><input type="date" value={issue} onChange={e => e.target.value && setIssue(e.target.value)}/></label>
      <label className="field"><span className="field-label">Due date</span><input type="date" value={due} onChange={e => e.target.value && setDue(e.target.value)}/></label>
    </div>
    {rule.steps.some(step => step.schedule.anchor==='approval') && <label className="field">
      <span className="field-label">Approval time (UTC)</span>
      <input type="datetime-local" value={approval} onChange={e=>e.target.value && setApproval(e.target.value.slice(0,16))}/>
    </label>}
    {state.status === 'error' && <p role="alert" className="inline-error">{state.message}
      {state.message==='Preview unavailable' && <button type="button" className="link-button" onClick={()=>tryAgain(n=>n+1)}>Retry</button>}
    </p>}
    {state.status === 'loading' && <LoadingRegion label="Preparing preview"><RowsSkeleton rows={2} shape="tile" end={false}/></LoadingRegion>}
    {state.status === 'ready' && <ol className="timeline">{state.preview.occurrences.map(o => <li key={o.step_index} className="tone-accent">
      <span className="timeline-dot"><Icon as={CalendarClock} size={16}/></span>
      <span className="timeline-body"><strong>{o.step_name}</strong><small>{formatInstant(o.local, rule.timezone)} local · {o.utc.slice(0, 16).replace('T', ' ')} UTC{o.note ? ' · ' + o.note : ''}</small></span>
    </li>)}</ol>}
  </section>;
}

export function Simulation({rule, titleId = 'sim-title', includeReplies = false}: {rule: RuleInput; titleId?:string; includeReplies?:boolean}) {
  const request = usePlanRequest();
  const [scenario, setScenario] = useState('unpaid');
  const [result, setResult] = useState<Simulated[] | null>(null);
  const [error, setError] = useState('');
  const body = JSON.stringify(rule);
  useEffect(() => {
    const controller = new AbortController();
    const scenarioFacts = SCENARIOS.find(s => s.value === scenario)?.facts ?? SCENARIOS[0]!.facts;
    setResult(null);
    setError('');
    const timer = window.setTimeout(() => {
      request('/api/v1/automation/simulate', isSimulation, controller.signal, {rule: JSON.parse(body) as unknown, facts: scenarioFacts})
        .then(next => { if (!controller.signal.aborted) setResult(next); }).catch((e: unknown) => { if (!isAbort(e) && !controller.signal.aborted) setError('Dry run unavailable'); });
    }, 350);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [body, scenario, request]);
  return <section className="card" aria-labelledby={titleId}>
    <div className="section-header"><h3 id={titleId}><Icon as={FlaskConical} size={18}/>Dry run</h3><span className="muted-note">Sends nothing</span></div>
    <Segmented label="Test scenario" value={scenario} onChange={setScenario} options={SCENARIOS.filter(s => includeReplies || s.value !== 'reply').map(s => ({value: s.value, label: s.label}))}/>
    {error && <p role="alert" className="inline-error">{error}</p>}
    {!result && !error && <LoadingRegion label="Running test"><RowsSkeleton rows={2} shape="tile" end={false}/></LoadingRegion>}
    {result && <ul className="sim-list" aria-live="polite">{result.map((r, i) => <li key={i}>
      <span className="row-main"><strong>{r.step}</strong><small>{branchLabel(r.branch)} · {labelFor(r.action)}</small></span>
      {r.blocked_by_safety ? <Badge tone="warning">Blocked · {r.blocked_by_safety}</Badge> : r.action.startsWith('send') ? <Badge tone="positive">Would send</Badge> : <Badge>No email</Badge>}
    </li>)}</ul>}
  </section>;
}
