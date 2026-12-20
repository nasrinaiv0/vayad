import {useEffect, useRef, useState} from 'react';
import {ChevronDown} from 'lucide-react';
import {ApiError} from '../../lib/api';
import {formatDate, formatMinor} from '../../lib/format';
import {Dialog} from '../../components/ui/Dialog';
import {Icon} from '../../components/ui/primitives';
import {COLLECTION_TIMING, describeCondition, labelFor} from './ruleModel';
import type {Draft} from './GroupCollection';
import {clientPage, memberships, collectionPath, completeScope, confirmsCommand, groupRequest, isCheckpoints, isList, isOverview, isWorkflow,
  message, metrics, workflows, missingChoices, type Options, type Checkpoint, type Choice, type Command, type Membership,
  type Overview, type Summary, type Workflow} from './collection';

// One request at a time per control. Reads are aborted when the control unmounts or React
// Activity hides its tab. Writes are never aborted: the server may already have applied them, so
// the control stays busy until the answer arrives and then shows the real outcome.
type Operation = {controller: AbortController; write: boolean};
export function useOperation() {
  const current = useRef<Operation|null>(null);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  useEffect(() => {
    // Activity re-runs this when a hidden tab is shown again: an aborted read has ended, a write may still be running.
    if (!current.current) setBusy(false);
    return () => {
      if (current.current && !current.current.write) { current.current.controller.abort(); current.current=null; }
    };
  }, []);
  async function run(fn:(signal:AbortSignal)=>Promise<void>, kind:'read'|'write'='read') {
    if (current.current) return;
    const operation:Operation = {controller:new AbortController(), write:kind==='write'};
    current.current=operation;
    setBusy(true);
    setError('');
    try { await fn(operation.controller.signal); }
    catch(e) { if (!operation.controller.signal.aborted) setError(message(e)); }
    finally { if (current.current===operation) { current.current=null; setBusy(false); } }
  }
  return {busy,error,run};
}

export function BusinessActivity({owner}:{owner:string}) {
  const [workspaces,setWorkspaces]=useState<Membership[]>();
  const [selected,select]=useState('');
  const {error,busy,run}=useOperation();
  const fetchScopes=()=>run(async signal=>setWorkspaces(await memberships(owner,signal)));
  useEffect(()=>{ void fetchScopes(); },[owner]);
  const member=workspaces?.find(row=>row.id===selected && row.owner===owner);
  return <div className="form-stack">
    {error && <p role="alert">{error} <button className="link-button" onClick={()=>void fetchScopes()}>Retry</button></p>}
    {busy && <p role="status">Checking access…</p>}
    {workspaces && (!workspaces.length ? <p>No business workspaces for this account.</p> :
      <label className="field">Business workspace<select value={selected} onChange={e=>select(e.target.value)}>
        <option value="">Select a workspace</option>{workspaces.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}
      </select></label>)}
    {member && <BusinessClients key={member.id} member={member}/>}
  </div>;
}

function BusinessClients({member}:{member:Membership}) {
  const [rows,setRows]=useState<Choice[]>([]);
  const [more,setMore]=useState(false);
  const {error,busy,run}=useOperation();
  const fetchClients=(offset:number)=>run(async signal=>{
    const page=await clientPage(member,offset,signal);
    setRows(old=>[...old.slice(0,offset),...page.items]);
    setMore(page.more);
  });
  useEffect(()=>{void fetchClients(0);},[member]);
  return <>
    {busy && <p role="status">Loading clients…</p>}
    {error && <p role="alert">{error} <button className="link-button" onClick={()=>void fetchClients(rows.length)}>Retry</button></p>}
    {!busy && !error && !rows.length && <p>No clients found in this workspace.</p>}
    {more && !error && <button className="link-button" disabled={busy} onClick={()=>void fetchClients(rows.length)}>Load more clients</button>}
    {!!rows.length && <ClientHistory member={member} clients={rows}/>}
  </>;
}

export function ClientHistory({member,clients,day}:{member:Membership;clients:Choice[];day?:number}) {
  const [id,choose]=useState('');
  return <>
    <p>No recorded reply does not establish delivery. Only verified payment can clear an outstanding balance.</p>
    <label className="field">Business client<select value={id} onChange={e=>choose(e.target.value)}>
      <option value="">Select a client</option>{clients.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
    </select></label>
    {id && <Records key={id} member={member} id={id} day={day}/>}
  </>;
}

function Records({member,id,day}:{member:Membership;id:string;day:number|undefined}) {
  const [rows,setRows]=useState<Checkpoint[]>([]);
  const [cursor,setCursor]=useState<string|null>(null);
  const {busy,run,error}=useOperation();
  const load=(before:string|null)=>run(async signal=>{
    const page=await groupRequest(member,'/api/v1/automation/clients/'+id+'/collection-profile'+
      (before?'?before='+encodeURIComponent(before):''),isCheckpoints,signal);
    setRows(old=>[...old,...page.items.filter(row=>!day || row.data.days_overdue_checkpoint===day)]);
    setCursor(page.next_before);
  });
  useEffect(()=>{ void load(null); },[]);
  return <>
    {rows.map(({data,id,observed_at})=><article key={id} className="card panel-card">
      <h3>{data.invoice_number} · Day {data.days_overdue_checkpoint}</h3>
      <p>Due {formatDate(data.due_date)} · Observed {formatDate(observed_at.slice(0,10))}</p>
      <p>Original {formatMinor(data.currency,data.original_minor)} · Outstanding {formatMinor(data.currency,data.outstanding_minor)}</p>
      <p>No recorded reply · {data.prior_delivery_confirmed?'Prior delivery confirmed':'Delivery unconfirmed'}</p>
    </article>)}
    {error && <p role="alert">{error}</p>}
    {busy && <p role="status">Checking activity…</p>}
    {!busy && !error && !rows.length && <p>No {day ? 'day '+day+' ' : ''}records in the pages checked.</p>}
    {(cursor||error) && <button type="button" className="button secondary" disabled={busy} onClick={()=>void load(cursor)}>Check more activity</button>}
  </>;
}

const instructions = {
  activate:'These rules apply to new collections in the sandbox. No real emails will be sent.',
  pause:'Hold active assignments and future scheduling.',
  resume:'Resume the previously approved revision. Ambiguous or corrected assignments stay on hold.',
  stop:'Cancel jobs that have not been dispatched. Existing activity stays on record.',
};
type Action=Command['action'];

function ApprovalSchedule({rule}:{rule:Workflow['rule']}) {
  const {policy}=rule;
  const cap=Math.min(policy.max_sends,rule.steps.length);
  return <div className="approval-schedule">
    <p><strong>Local times</strong> · {rule.timezone}</p>
    <ol aria-label="Reminder schedule" role="list">
      {rule.steps.map((step,index)=>{
        const clauses=step.clauses??[];
        const otherwise=labelFor(step.otherwise);
        return <li key={index}>
          <details>
            <summary>
              <time>{step.schedule.local_time}</time>
              <span>{COLLECTION_TIMING[index]}<small>{clauses.length?labelFor(clauses[0]!.then):otherwise}
                {clauses.length>1 && ' +'+(clauses.length-1)}</small></span>
              <Icon as={ChevronDown} size={16}/>
            </summary>
            <div>
              <strong>{step.name}</strong>
              {clauses.map((clause,i)=><p key={i}>{i>0 && 'Next · '}{describeCondition(clause.when)} · <b>{labelFor(clause.then)}</b></p>)}
              <p>{clauses.length?'Otherwise':'Every time'} · <b>{otherwise}</b></p>
            </div>
          </details>
        </li>;
      })}
    </ol>
    <p className="fine-print">Up to {cap} {cap===1?'email':'emails'} per invoice · At least {policy.min_spacing_hours} {policy.min_spacing_hours===1?'hour':'hours'} apart
      {policy.business_days_only && ' · Weekdays only'}
      {policy.quiet_hours && ' · Quiet hours '+policy.quiet_hours.start+'–'+policy.quiet_hours.end}</p>
  </div>;
}

type WorkflowProps={
  optionsReady:boolean; options:Options; forecastReady:boolean; onBusy:(busy:boolean)=>void;
  member:Membership; draft:Draft; dirty:boolean; load:(record:Workflow|null)=>void;
};
export function SavedWorkflows({member,draft,dirty,load,onBusy,options,optionsReady,forecastReady}:WorkflowProps) {
  const [rows,setRows]=useState<Summary[]>([]);
  const [current,setCurrent]=useState<Workflow|null>(null);
  const [cursor,setCursor]=useState<string|null>(null);
  const [overview,setOverview]=useState<Overview>();
  const [refresh,setRefresh]=useState(0);
  const [conflict,setConflict]=useState<Workflow|null>(null);
  const [command,confirm]=useState<Command>();
  const [id,setId]=useState(()=>crypto.randomUUID() as string);
  const {busy,run,error}=useOperation();
  useEffect(()=>{onBusy(busy);return ()=>onBusy(false);},[busy,onBusy]);
  const [notice,setNotice]=useState('');
  const [listError,setListError]=useState('');
  useEffect(()=>{
    const controller=new AbortController();
    const {signal}=controller;
    setListError(''); setOverview(undefined);
    void Promise.all([groupRequest(member,workflows,isList,signal),groupRequest(member,workflows+'/overview',isOverview,signal)])
      .then(([page,info])=>{if (!signal.aborted) {setRows(page.items);setCursor(page.next_after);setOverview(info);}})
      .catch(e=>{if (!signal.aborted) setListError(message(e));});
    return ()=>controller.abort();
  },[member,refresh]);
  const read=async (key:string,signal:AbortSignal)=>{
    const row=await groupRequest(member,workflows+'/'+key,isWorkflow,signal);
    if (row.id!==key) throw new ApiError('Unexpected record',502);
    return row;
  };
  function select(row:Workflow|null) {
    setCurrent(row); load(row); setConflict(null); setId(row?.id??crypto.randomUUID()); setNotice('');
  }
  const save=()=>run(async signal=>{
    setNotice('');
    try {
      const expected=current?.revision??0;
      const record=await groupRequest(member,workflows+'/'+id,isWorkflow,signal,'PUT',{...draft,expected_revision:expected});
      if (record.id!==id || record.revision!==expected+1) throw new ApiError('Unexpected record',502);
      select(record); setRefresh(n=>n+1);setNotice('Draft saved. Approval is separate.');
    } catch(e) {
      if (e instanceof ApiError && e.status===409) setConflict(await read(id,signal));
      throw e;
    }
  }, 'write');
  const {scope,connection_id}=draft;
  const unavailable=missingChoices(options.clients,scope.client_ids).length>0 ||
    missingChoices(options.folders,scope.folder_ids).length>0 ||
    missingChoices(options.groups,scope.client_group_ids).length>0 ||
    (!!connection_id && !options.connections.some(row=>row.id===connection_id));
  const canActivate=optionsReady && forecastReady && completeScope(scope) && !!connection_id && !unavailable;
  const names=(choices:Choice[],ids:string[]=[])=>ids.map(id=>choices.find(c=>c.id===id)?.name).join(', ');
  // A draft must never obscure the controls for an already approved reminder.
  const allowed=(action:Action)=>!!current && !conflict && (
    action==='pause' ? current.status==='active' :
    action==='stop' ? current.status==='active'||current.status==='paused' :
    action==='resume' ? !dirty && current.status==='paused' :
    !dirty && current.status!=='paused' && current.active_revision!==current.revision && canActivate
  );
  const control=(action:Action)=>current && allowed(action) &&
    confirm({command_id:crypto.randomUUID(),action,expected_revision:current.revision,expected_status:current.status});
  const execute=()=>run(async signal=>{
    if (!command || !current || !allowed(command.action) || current.revision!==command.expected_revision ||
        current.status!==command.expected_status) return;
    try {
      const state=await groupRequest(member,workflows+'/'+id+'/control',confirmsCommand(current,command),signal,'POST',command);
      setCurrent({...current,...state}); setRefresh(n=>n+1);confirm(undefined); setNotice('Sandbox status updated.');
    } catch(e) {
      if (e instanceof ApiError && e.status===409) {confirm(undefined);setConflict(await read(id,signal));}
      throw e;
    }
  }, 'write');
  return <section className="card panel-card" aria-label="Sandbox workflows">
    <h3>Sandbox workflows</h3>
    {listError && <p role="alert">{listError} <button className="link-button" onClick={()=>setRefresh(n=>n+1)}>Retry</button></p>}
    <label className="field">Saved workflow<select value={current?.id??''} disabled={busy||dirty}
      onChange={e=>{const key=e.target.value; if (key) void run(async signal=>select(await read(key,signal))); else select(null);}}>
      <option value="">New workflow</option>
      {current && !rows.some(r=>r.id===current.id) && <option value={current.id}>{current.name}</option>}
      {rows.map(row=><option key={row.id} value={row.id}>{row.name} · v{row.revision}</option>)}
    </select></label>
    {cursor && <button className="link-button" disabled={busy} onClick={()=>void run(async signal=>{
      const page=await groupRequest(member,workflows+'?after='+encodeURIComponent(cursor),isList,signal);
      setRows([...rows,...page.items]);setCursor(page.next_after);
    })}>More workflows</button>}
    {current && <p>Saved v{current.revision} · {current.status} · {current.active_revision ? 'Approved v'+current.active_revision : 'No approved revision'}</p>}
    {optionsReady && unavailable && <p role="alert">Review unavailable selections. Remove or replace missing clients, groups, folders or senders before approval.</p>}
    <button className="button primary" disabled={!optionsReady||unavailable||!completeScope(draft.scope)||busy||!!conflict||(!dirty&&!!current)} onClick={()=>void save()}>Save draft</button>
    {dirty && !conflict && <button className="button secondary" disabled={busy} onClick={()=>select(current)}>Discard edits</button>}
    {notice && !dirty && <p role="status">{notice}</p>}
    {error && !command && <p role="alert">{error}</p>}
    {conflict && <><p>Latest saved version · {conflict.name} v{conflict.revision} ({conflict.status})</p>
      <button className="button secondary" onClick={()=>select(conflict)}>Load latest and discard edits</button>
      {dirty && <button className="button secondary" onClick={()=>{setConflict(null);setCurrent(null);setId(crypto.randomUUID());}}>Keep edits as new draft</button>}</>}
    {current && !dirty && !conflict && current.status!=='paused' && current.active_revision!==current.revision && !forecastReady &&
      <p className="fine-print">Check the schedule preview before approval.</p>}
    {current && !conflict && <div className="button-row">
      {!dirty && current.status!=='paused' && current.active_revision!==current.revision &&
        <button className="button secondary" disabled={busy||!canActivate} onClick={()=>control('activate')}>Approve sandbox schedule</button>}
      {current.status==='active' && <button className="button secondary" disabled={busy} onClick={()=>control('pause')}>Pause</button>}
      {!dirty && current.status==='paused' && <button className="button secondary" disabled={busy} onClick={()=>control('resume')}>Resume</button>}
      {['active','paused'].includes(current.status) && <button className="button secondary" disabled={busy} onClick={()=>control('stop')}>Stop</button>}
    </div>}
    {overview && <details><summary>Workspace activity</summary><dl className="facts">
      {(Object.keys(metrics) as Array<keyof Overview>).map(key=><div key={key}><dt>{metrics[key]}</dt><dd>{overview[key]}</dd></div>)}
    </dl></details>}
    {command && <Dialog open title={command.action==='activate'?'Review schedule':'Confirm sandbox change'} busy={busy} onClose={()=>confirm(undefined)}>
      <div className="form-stack"><p>{member.name} · {current?.name} · Saved v{command.expected_revision}</p>
        {command.action!=='activate' && <strong>Approved v{current?.active_revision}</strong>}
        <p>{instructions[command.action]}</p>
        {dirty && <p className="fine-print">Unsaved edits stay in this editor.</p>}
        {command.action==='activate' && current && <>
          <dl className="approval-scope">
            <dt>Folders</dt><dd>{scope.all_folders?'All folders':names(options.folders,scope.folder_ids)}</dd>
            <dt>Clients</dt><dd>{scope.all_clients?'All eligible clients':[names(options.clients,scope.client_ids),names(options.groups,scope.client_group_ids)].filter(Boolean).join(', ')}</dd>
            <dt>Sender</dt><dd>{options.connections.find(c=>c.id===connection_id)?.name}</dd>
          </dl>
          <ApprovalSchedule rule={current.rule}/>
        </>}
        {error && <p role="alert">{error}</p>}
        <div className="button-row stretch"><button className="button secondary" disabled={busy} onClick={()=>confirm(undefined)}>Cancel</button>
          <button className="button primary" disabled={busy||!allowed(command.action)} onClick={()=>void execute()}>
            {command.action==='activate'?'Approve schedule':'Confirm '+command.action}
          </button></div>
      </div>
    </Dialog>}
  </section>;
}
