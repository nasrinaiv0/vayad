import {usePlanRequest} from '../../lib/planRequest';
import {useEffect, useMemo, useRef, useState} from 'react';
import {ACTIONS, ANCHORS, conditionFor, presetFor, type Anchor, type RuleInput, type StepModel} from './ruleModel';
import {RuleStep} from './RuleStep';
import './automation.css';
import {WorkflowPreview} from './WorkflowPreview';
import {FlaskConical, Lock, Plus} from 'lucide-react';
import {Badge, Icon, Toggle} from '../../components/ui/primitives';
import {isAbort, isObject, isInt} from '../../lib/api';
import {PanelSkeleton} from '../../components/ui/Skeletons';

type Policy = NonNullable<RuleInput['policy']>;

export const ZONES = Array.from(new Set(['Asia/Manila', 'Asia/Singapore', 'Asia/Tokyo', 'Australia/Sydney', 'Europe/London', 'America/New_York', 'America/Los_Angeles', 'UTC',
  Intl.DateTimeFormat().resolvedOptions().timeZone, ...(Intl.supportedValuesOf?.('timeZone') ?? [])]));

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

    <WorkflowPreview rule={payload}/>

    <div className="card gate">
      <Icon as={Lock} size={18}/>
      <div><strong>Approve &amp; enable</strong><p>Live sending is unavailable. Clients won’t receive messages from this preview.</p></div>
      <button type="button" className="button primary" disabled>Approve &amp; enable</button>
    </div>
  </div>;
}
