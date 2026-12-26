import {useEffect, useState} from 'react';
import {CalendarCheck} from 'lucide-react';
import {ApiError} from '../../lib/api';
import {formatDate, formatMinor} from '../../lib/format';
import {Dialog} from '../../components/ui/Dialog';
import {Icon} from '../../components/ui/primitives';
import {useOperation} from './useOperation';
import {ApprovalDetails,ApprovalReview} from './ApprovalReview';
import type {Draft} from './planState';
import {choicePage, clientLabels, mergeChoices, memberships, collectionPath, completeScope, confirmsCommand, groupRequest, isCheckpoints, isList, isOverview, isWorkflow,
  message, metrics, workflows, missingScope, type Options, type Checkpoint, type Choice, type Command, type Membership,
  type Overview, type Summary, type Workflow} from './collection';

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
      <label className="field"><span className="field-label">Business workspace</span><select value={selected} onChange={e=>select(e.target.value)}>
        <option value="">Select a workspace</option>{workspaces.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}
      </select></label>)}
    {member && <BusinessClients key={member.id} member={member}/>}
  </div>;
}

function BusinessClients({member}:{member:Membership}) {
  const [rows,setRows]=useState<Choice[]>([]);
  const [next,setNext]=useState<number|null>(0);
  const {error,busy,run}=useOperation();
  const fetchClients=(offset:number)=>run(async signal=>{
    const page=await choicePage(member,'clients',offset,signal);
    if(signal.aborted)return;
    setRows(old=>mergeChoices(offset?old:[],page.items));
    setNext(page.next);
  });
  useEffect(()=>{void fetchClients(0);},[member]);
  return <>
    {busy && <p role="status">Loading clients…</p>}
    {error && <p role="alert">{error} <button className="link-button" onClick={()=>void fetchClients(next??0)}>Retry</button></p>}
    {!busy && !error && !rows.length && <p>No clients found in this workspace.</p>}
    {!!next && !error && <button className="link-button" disabled={busy} onClick={()=>void fetchClients(next)}>Load more clients</button>}
    {!!rows.length && <ClientHistory member={member} clients={clientLabels(rows)}/>}
  </>;
}

export function ClientHistory({member,clients,day}:{member:Membership;clients:Choice[];day?:number}) {
  const [id,choose]=useState('');
  return <>
    <p>No recorded reply does not establish delivery. Only verified payment can clear an outstanding balance.</p>
    <label className="field"><span className="field-label">Business client</span><select value={id} onChange={e=>choose(e.target.value)}>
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
  stop:'Cancel jobs that have not been dispatched. Existing activity stays on record.',
};
type Action=Command['action'];

type WorkflowProps={
  optionsReady:boolean; options:Options; forecastReady:boolean; expire:()=>void; onBusy:(busy:boolean)=>void;
  member:Membership; draft:Draft; dirty:boolean; load:(record:Workflow|null)=>void;
};
export function SavedWorkflows({member,draft,dirty,load,onBusy,options,optionsReady,forecastReady,expire}:WorkflowProps) {
  const [rows,setRows]=useState<Summary[]>([]);
  const [current,setCurrent]=useState<Workflow|null>(null);
  const [cursor,setCursor]=useState<string|null>(null);
  const [overview,setOverview]=useState<Overview>();
  const [refresh,setRefresh]=useState(0);
  const [conflict,setConflict]=useState<Workflow|null>(null);
  const [command,confirm]=useState<Command>();
  const [inspecting,setInspecting]=useState(false);
  const [id,setId]=useState(()=>crypto.randomUUID() as string);
  const {busy,run,error}=useOperation();
  useEffect(()=>{onBusy(busy);return ()=>onBusy(false);},[busy,onBusy]);
  const [notice,setNotice]=useState('');
  const [listError,setListError]=useState('');
  // An access denial on any workflow read or command invalidates invoice
  // evidence as well, including an in-flight page or a trace on the map.
  const request:typeof groupRequest=async (...args)=>{
    try { return await groupRequest(...args); }
    catch (error) {
      if(!args[3].aborted && error instanceof ApiError && (error.status===401 || error.status===403)){
        expire();
        setRows([]);setCursor(null);setOverview(undefined);setConflict(null);
        if(args[4]==='POST')confirm(undefined);
      }
      throw error;
    }
  };
  useEffect(()=>{
    const controller=new AbortController();
    const {signal}=controller;
    setListError(''); setOverview(undefined);
    void Promise.all([request(member,workflows,isList,signal),request(member,workflows+'/overview',isOverview,signal)])
      .then(([page,info])=>{if (!signal.aborted) {setRows(page.items);setCursor(page.next_after);setOverview(info);}})
      .catch(e=>{if (!signal.aborted) setListError(message(e));});
    return ()=>controller.abort();
  },[member,refresh,expire]);
  const read=async (key:string,signal:AbortSignal)=>{
    const row=await request(member,workflows+'/'+key,isWorkflow,signal);
    if (row.id!==key) throw new ApiError('Unexpected record',502);
    return row;
  };
  function select(row:Workflow|null) {
    setCurrent(row); load(row); setConflict(null); setId(row?.id??crypto.randomUUID()); setNotice('');
  }
  const refreshApproval=()=>run(async signal=>{
    if(!current)return;
    const latest=await read(current.id,signal);
    if(signal.aborted)return;
    setInspecting(false);
    confirm(undefined);
    if(dirty)setConflict(latest);
    else select(latest);
    setRefresh(n=>n+1);
  });
  const save=()=>run(async signal=>{
    setNotice('');
    try {
      const expected=current?.revision??0;
      const record=await request(member,workflows+'/'+id,isWorkflow,signal,'PUT',{...draft,expected_revision:expected});
      if (record.id!==id || record.revision!==expected+1) throw new ApiError('Unexpected record',502);
      select(record); setRefresh(n=>n+1);setNotice('Plan saved. Approval is separate.');
    } catch(e) {
      if (e instanceof ApiError && e.status===409) setConflict(await read(id,signal));
      throw e;
    }
  }, 'write');
  const {scope,connection_id}=draft;
  const unavailable=missingScope(options,scope,connection_id);
  const canActivate=optionsReady && forecastReady && completeScope(scope) && !!connection_id && !unavailable;
  // A draft must never obscure the controls for an already approved reminder.
  const allowed=(action:Action)=>!!current && !conflict && (
    action==='pause' ? current.status==='active' :
    action==='stop' ? current.status==='active'||current.status==='paused' :
    action==='resume' ? !dirty && current.status==='paused' :
    !dirty && current.status!=='paused' && current.active_revision!==current.revision && canActivate
  );
  const control=(action:Action)=>current && allowed(action) &&
    confirm({command_id:crypto.randomUUID(),action,expected_revision:current.revision,
      expected_status:current.status,expected_active_revision:current.active_revision});
  const execute=()=>run(async signal=>{
    if (!command || !current || !allowed(command.action) || current.revision!==command.expected_revision ||
        current.status!==command.expected_status || current.active_revision!==command.expected_active_revision) return;
    try {
      const state=await request(member,workflows+'/'+id+'/control',confirmsCommand(current,command),signal,'POST',command);
      setCurrent({...current,...state}); setRefresh(n=>n+1);confirm(undefined); setNotice('Sandbox status updated.');
    } catch(e) {
      if (e instanceof ApiError && e.status===409) {confirm(undefined);setConflict(await read(id,signal));}
      throw e;
    }
  }, 'write');
  const unchanged=!dirty&&!!current;
  return <section className="card panel-card" aria-label="Sandbox plans">
    <h3>Sandbox plans</h3>
    {listError && <p role="alert">{listError} <button className="link-button" onClick={()=>setRefresh(n=>n+1)}>Retry</button></p>}
    <label className="field"><span className="field-label">Saved plan</span><select value={current?.id??''} disabled={busy||dirty}
      onChange={e=>{const key=e.target.value; if (key) void run(async signal=>select(await read(key,signal))); else select(null);}}>
      <option value="">New plan</option>
      {current && !rows.some(r=>r.id===current.id) && <option value={current.id}>{current.name}</option>}
      {rows.map(row=><option key={row.id} value={row.id}>{row.name.trim() || 'Untitled plan'} · v{row.revision}</option>)}
    </select></label>
    {cursor && <button className="link-button" disabled={busy} onClick={()=>void run(async signal=>{
      const page=await request(member,workflows+'?after='+encodeURIComponent(cursor),isList,signal);
      setRows([...rows,...page.items]);setCursor(page.next_after);
    })}>More plans</button>}
    {current && <p>Saved v{current.revision} · {current.status} · {current.active_revision ? 'Approved v'+current.active_revision : 'No approved revision'}</p>}
    {current?.active_revision && !conflict && <button type="button" className="link-button" disabled={busy}
      aria-haspopup="dialog" onClick={()=>setInspecting(true)}>
      <Icon as={CalendarCheck} size={17}/>View approved schedule
    </button>}
    {optionsReady && unavailable && <p role="alert">Review unavailable selections. Remove or replace missing clients, groups, folders or senders before approval.</p>}
    <button className={'button primary'+(unchanged?' is-idle':'')} disabled={!optionsReady||unavailable||!completeScope(draft.scope)||busy||!!conflict}
      aria-disabled={unchanged} onClick={()=>{if(!unchanged) void save();}}>Save plan</button>
    {dirty && !conflict && <button className="button secondary" disabled={busy} onClick={()=>select(current)}>Discard edits</button>}
    {notice && !dirty && <p role="status">{notice}</p>}
    {error && !command && <p role="alert">{error}</p>}
    {conflict && <><p>Latest saved version · {conflict.name} v{conflict.revision} ({conflict.status})</p>
      <button className="button secondary" onClick={()=>select(conflict)}>Load latest and discard edits</button>
      {dirty && <button className="button secondary" onClick={()=>{setConflict(null);setCurrent(null);setId(crypto.randomUUID());}}>Keep edits as new plan</button>}</>}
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
    {current && (inspecting || command?.action==='resume') &&
      <ApprovalReview member={member} current={current} request={request} writing={busy}
        known={options.clients} refresh={()=>void refreshApproval()}
        writeError={error} resume={command?.action==='resume'?()=>void execute():undefined}
        close={()=>{setInspecting(false);confirm(undefined);}}/>}
    {command && command.action!=='resume' && <Dialog open title={command.action==='activate'?'Review schedule':'Confirm sandbox change'} busy={busy} onClose={()=>confirm(undefined)}>
      <div className="form-stack"><p>{member.name} · {current?.name.trim() || 'Untitled plan'} · Saved v{command.expected_revision}</p>
        {command.action!=='activate' && <strong>Approved v{command.expected_active_revision}</strong>}
        <p>{instructions[command.action]}</p>
        {dirty && <p className="fine-print">Unsaved edits stay in this editor.</p>}
        {command.action==='activate' && current && <ApprovalDetails definition={current} options={options}/>}
        {error && <p role="alert">{error}</p>}
        <div className="button-row stretch"><button className="button secondary" disabled={busy} onClick={()=>confirm(undefined)}>Cancel</button>
          <button className="button primary" disabled={busy||!allowed(command.action)} onClick={()=>void execute()}>
            {command.action==='activate'?'Approve schedule':'Confirm '+command.action}
          </button></div>
      </div>
    </Dialog>}
  </section>;
}
