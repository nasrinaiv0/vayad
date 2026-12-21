import {useEffect, useState} from 'react';
import {CalendarClock, FlaskConical} from 'lucide-react';
import {Badge, Icon, Segmented} from '../../components/ui/primitives';
import {LoadingRegion, RowsSkeleton} from '../../components/ui/Skeletons';
import {ApiError, isAbort} from '../../lib/api';
import {addDays, useDraft} from '../../lib/draft';
import {formatInstant} from '../../lib/format';
import {usePlanRequest} from '../../lib/planRequest';
import type {components} from '../../schema';
import {isForecast,type Forecast} from './forecast';
import {branchLabel, labelFor, type RuleInput} from './ruleModel';

type Facts = components['schemas']['ScenarioFacts'];
export type Outcome = Forecast['simulation'][number]['path'];
export type Scenario = 'unpaid'|'partial'|'paid'|'reply'|'disputed'|'proof'|'pending'|'optout'|'extension'|'disconnected';

const BASE:Facts={payment_status:'unpaid',outstanding_minor:2500000,overdue:false,days_past_due:0,
  connection_healthy:true,disputed:false,extension_requested:false,invoice_issued:true,payment_pending:false,
  proof_pending:false,recipient_valid:true,reply_observed:false,sends_so_far:0};
export const SCENARIOS:ReadonlyArray<{value:Scenario; label:string; facts:Facts}>=[
  {value:'unpaid',label:'Unpaid',facts:BASE},
  {value:'partial',label:'Partly paid',facts:{...BASE,payment_status:'partially_paid',outstanding_minor:1500000}},
  {value:'paid',label:'Paid',facts:{...BASE,payment_status:'paid',outstanding_minor:0}},
  {value:'reply',label:'Replied',facts:{...BASE,reply_observed:true}},
  {value:'disputed',label:'Disputed',facts:{...BASE,disputed:true}},
  {value:'pending',label:'Payment pending',facts:{...BASE,payment_pending:true}},
  {value:'proof',label:'Proof pending',facts:{...BASE,proof_pending:true}},
  {value:'extension',label:'More time requested',facts:{...BASE,extension_requested:true}},
  {value:'optout',label:'Opted out',facts:{...BASE,recipient_valid:false}},
  {value:'disconnected',label:'Email disconnected',facts:{...BASE,connection_healthy:false}},
];

const commonCases=SCENARIOS.slice(0,4).map(({value,label})=>({value,label}));
const otherCases=SCENARIOS.slice(4);
const guidance:Record<Scenario,string>={
  unpaid:'Check the balance before each reminder.',
  partial:'Reminders cover only the remaining balance.',
  paid:'Payment is complete. No more collection reminders.',
  reply:'Read the reply before following up.',
  disputed:'Review the dispute before following up.',
  pending:'Wait for the payment to clear.',
  proof:'Check the proof of payment before following up.',
  extension:'Review the new due date with your client.',
  optout:'This client has opted out of email.',
  disconnected:'Reconnect email before sending reminders.',
};

type Result = {key:string; status:'ready'; forecast:Forecast}|{key:string; status:'error'; message:string};

// The timeline, outcome wires and dry run always describe the same request.
// Even before the cleanup effect runs, an edit invalidates old results.
export function useWorkflowPreview(rule:RuleInput,timingProblem='') {
  const {draft}=useDraft();
  const request=usePlanRequest();
  const [scenario,selectScenario]=useState<Scenario>('unpaid');
  const [issue,setIssue]=useState(draft.issueDate);
  const [due,setDue]=useState(()=>addDays(draft.issueDate,draft.termsDays));
  const [approval,setApproval]=useState(()=>new Date().toISOString().slice(0,16));
  const [result,setResult]=useState<Result>();
  const [attempt,retry]=useState(0);
  const test=SCENARIOS.find(item=>item.value===scenario)!;
  const body:components['schemas']['SchedulePreviewRequest']={
    rule,issue_date:issue,due_date:due,approved_at:approval+':00Z',facts:test.facts,
  };
  const key=JSON.stringify(body);
  useEffect(()=>{
    const controller=new AbortController();
    const {signal}=controller;
    if(timingProblem || due<issue) {
      setResult({key,status:'error',message:timingProblem || 'Due date must be on or after the issue date.'});
      return;
    }
    setResult(undefined);
    const timer=window.setTimeout(()=>{
      const input=JSON.parse(key) as typeof body;
      request('/api/v1/automation/preview',(v):v is Forecast=>isForecast(v,input.rule),signal,input)
        .then(forecast=>{if(!signal.aborted)setResult({key,status:'ready',forecast});})
        .catch((e:unknown)=>{
          if(signal.aborted||isAbort(e))return;
          const message=e instanceof ApiError && e.status===422 ?
            e.message==='Invalid draft input'?'Check the dates, times and number of conditions.':e.message:'Preview unavailable';
          setResult({key,status:'error',message});
        });
    },300);
    return ()=>{window.clearTimeout(timer);controller.abort();};
  },[key,issue,due,request,attempt,timingProblem]);
  const current=result?.key===key?result:undefined;
  const forecast=current?.status==='ready'?current.forecast:undefined;
  return {approval,setApproval,issue,setIssue,due,setDue,test,selectScenario,rule,forecast,
    path:forecast?.simulation[0]?.path, loading:!current, error:current?.status==='error'?current.message:'',
    retry:()=>{setResult(undefined);retry(n=>n+1);}};
}

type Preview=ReturnType<typeof useWorkflowPreview>;
export function WorkflowPreview({rule,timingProblem}:{rule:RuleInput;timingProblem:string}) {
  const preview=useWorkflowPreview(rule,timingProblem);
  return <PreviewPanels preview={preview}/>;
}

export function PreviewPanels({preview,group=false}:{preview:Preview;group?:boolean}) {
  const {rule,forecast,issue,setIssue,due,setDue,approval,setApproval,error,retry,loading,test,selectScenario}=preview;
  const titleId=group?'group-schedule':'preview-title';
  const runId=group?'group-test':'sim-title';
  const other=otherCases.find(s=>s.value===test.value);
  return <>
    <section className="card preview-panel" aria-labelledby={titleId} aria-busy={loading}>
      <div className="section-header"><h3 id={titleId} tabIndex={-1}><Icon as={CalendarClock} size={18}/>Schedule preview</h3>
        <span className="muted-note">{rule.timezone}</span>
      </div>
      <div className="field-row two">
        <label className="field"><span className="field-label">Issue date</span><input type="date" value={issue} onChange={e=>e.target.value && setIssue(e.target.value)}/></label>
        <label className="field"><span className="field-label">Due date</span><input type="date" value={due} onChange={e=>e.target.value && setDue(e.target.value)}/></label>
      </div>
      <label className="field">
        <span className="field-label">Approval time (UTC)</span>
        <input type="datetime-local" value={approval} onChange={e=>e.target.value && setApproval(e.target.value.slice(0,16))}/>
      </label>
      {error && <p role="alert" className="inline-error">{error}
        {error==='Preview unavailable' && <button type="button" className="link-button" onClick={retry}>Retry</button>}
      </p>}
      {loading && <LoadingRegion label="Preparing preview"><RowsSkeleton rows={2} shape="tile" end={false}/></LoadingRegion>}
      {forecast && <ol className="timeline">{forecast.occurrences.map(o=><li key={o.step_index} className="tone-accent">
        <span className="timeline-dot"><Icon as={CalendarClock} size={16}/></span>
        <span className="timeline-body"><strong>{o.step_name}</strong><small>{formatInstant(o.local,rule.timezone)} local · {o.utc.slice(0,16).replace('T',' ')} UTC{o.note?' · '+o.note:''}</small></span>
      </li>)}</ol>}
    </section>
    <section className="card preview-panel" aria-labelledby={runId}>
      <div className="section-header"><h3 id={runId}><Icon as={FlaskConical} size={18}/>Dry run</h3><span className="muted-note">Sends nothing</span></div>
      <div className="test-cases">
        <Segmented label="Test scenario" value={test.value} onChange={selectScenario} options={commonCases}/>
        <label className="field">
          <select aria-label="Other situations" value={other?.value??''} onChange={e=>{
            const next=otherCases.find(s=>s.value===e.target.value);
            if(next)selectScenario(next.value);
          }}>
            <option disabled value="">Other situations</option>
            {otherCases.map(s=><option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
        </label>
        {forecast && <p className="fine-print" role="status">{guidance[test.value]}</p>}
      </div>
      {loading && <LoadingRegion label="Running test"><RowsSkeleton rows={2} shape="tile" end={false}/></LoadingRegion>}
      {error && <p className="fine-print">Check the schedule above before testing this workflow.</p>}
      {forecast && <ul className="sim-list" aria-live="polite">{forecast.simulation.map(r=><li key={r.step_index}>
        <span className="row-main"><strong>{r.step}</strong>
          <small>{r.branch==='stopped'?'Stopped earlier':branchLabel(r.branch)+' · '+labelFor(r.action)}
            {r.profile_checkpoint?' · Day '+r.profile_checkpoint+' activity check':''}</small>
        </span>
        {r.blocked_by_safety?<Badge tone="warning">Blocked · {r.blocked_by_safety}</Badge>:
          r.action.startsWith('send_')?<Badge tone="positive">Would send</Badge>:<Badge>No email</Badge>}
      </li>)}</ul>}
    </section>
  </>;
}
