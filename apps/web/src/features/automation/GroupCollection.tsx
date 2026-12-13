import {useEffect, useState} from 'react';
import {MailPrompt} from '../mail/MailPrompt';
import {CalendarClock, CheckCheck, ChevronRight, FolderOpen, GitBranch, Mail, Phone, ReceiptText, Users, type LucideIcon} from 'lucide-react';
import {Dialog} from '../../components/ui/Dialog';
import {Badge, ErrorState, Toggle} from '../../components/ui/primitives';
import {PanelSkeleton} from '../../components/ui/Skeletons';
import {getJson} from '../../lib/api';
import {useWorkspaceData} from '../../lib/workspace';
import {ACTIONS, SchedulePreview, Simulation, ZONES} from './AutomationStudio';
import {collectionPath, emptyOptions, emptyScope, isRule, loadOptions, memberships, message,
  type Choice, type Membership, type Options, type Rule, type Scope, type Workflow} from './collection';
import {ClientHistory, Matches, SavedWorkflows} from './WorkspaceControls';

export type Draft = {rule:Rule; scope:Scope; connection_id:string|null};
type Node = {title:string; hint:string; icon:LucideIcon; kind:'folders'|'schedule'|'clients'|'send'|'decision'|'records'|'finish'|'sms'; index?:number};
const timing = ['3 days before','On the due date','7 days after','30 days after'];

export function GroupCollection({owner}:{owner:string|null}) {
  const [template,setTemplate] = useState<Rule>();
  const [businesses,setBusinesses] = useState<Membership[]>([]);
  const [business,setBusiness] = useState('');
  const [error,setError] = useState('');
  const [access,setAccess] = useState('');
  const [attempt,retry] = useState(0);
  const {capabilities} = useWorkspaceData();
  useEffect(() => {
    const controller = new AbortController();
    const {signal} = controller;
    setError(''); setAccess('');
    getJson(collectionPath+'/template',isRule,signal).then(rule => { if (!signal.aborted) setTemplate(rule); })
      .catch(() => { if (!signal.aborted) setError('Could not load the collection schedule.'); });
    if (owner) void memberships(owner,signal).then(rows => { if (!signal.aborted) setBusinesses(rows); })
      .catch(e => { if (!signal.aborted) setAccess(message(e)); });
    return () => controller.abort();
  },[owner,attempt]);
  if (error) return <ErrorState message={error} onRetry={() => retry(attempt+1)}/>;
  if (!template) return <PanelSkeleton rows={5} label="Loading collection schedule"/>;
  const member = businesses.find(b => b.id === business && b.owner === owner);
  return <>
    {access && <ErrorState message={access} onRetry={() => retry(attempt+1)}/>}
    {!!businesses.length && <label className="field"><span className="field-label">Business workspace</span>
      <select aria-label="Business workspace" aria-describedby="workspace-note" value={business} onChange={e=>setBusiness(e.target.value)}>
        <option value="">Practice with a sample</option>
        {businesses.map(b => <option key={b.id} value={b.id}>{b.name}{b.manage?'':' · Read only'}</option>)}
      </select>
      <small id="workspace-note">Switching workspaces clears unsaved workflow edits.</small></label>}
    <Editor key={member?.id ?? 'sample'} template={template} member={member}
      sandbox={capabilities?.group_collection_sandbox_configured === true}/>
  </>;
}

function Editor({template,member,sandbox}:{template:Rule;member:Membership|undefined;sandbox:boolean}) {
  const [draft,update] = useState<Draft>({rule:template,scope:emptyScope,connection_id:null});
  const [dirty,setDirty] = useState(false);
  const [editing,edit] = useState<Node>();
  const [options,setOptions] = useState<Options>(emptyOptions);
  const [failure,setFailure] = useState('');
  const [attempt,retry] = useState(0);
  const writable = !member || member.manage;
  const [saving,setSaving] = useState(false);
  const {rule,scope} = draft;
  useEffect(() => {
    if (!member) return;
    const controller = new AbortController();
    setFailure('');
    loadOptions(member, controller.signal, sandbox).then(rows => {if (!controller.signal.aborted) setOptions(rows);})
      .catch(e=>{if (!controller.signal.aborted) setFailure(message(e));});
    return () => controller.abort();
  },[member,attempt,sandbox]);
  const load = (record:Workflow|null) => {
    update(record ? {rule:record.rule,scope:record.scope,connection_id:record.connection_id} :
      {rule:template,scope:emptyScope,connection_id:null});
    setDirty(false);
  };
  const change = (next:Draft) => {update(next); setDirty(true);};
  const node = (item:Node) => <button type="button" className={'flow-node flow-'+item.kind} aria-haspopup="dialog" onClick={()=>edit(item)}>
    <span><item.icon size={19} aria-hidden="true"/></span>
    <span><strong>{item.title}</strong><small>{item.hint}</small></span>
    <ChevronRight size={17} aria-hidden="true"/>
  </button>;
  const send = (i:number) => {
    const step = rule.steps[i]!;
    const action = step.clauses?.[0]?.then ?? step.otherwise;
    return node({title:step.name,kind:'send',index:i,icon:Mail,
      hint:timing[i]+' · '+step.schedule.local_time+' · '+ACTIONS.find(a=>a.value===action)?.label});
  };
  return <div className="collection-layout">
    <div className="flow-canvas">
      <div className="flow-title"><h2>{rule.name}</h2><Badge tone="accent">{!member?'Practice':!writable?'Read only':sandbox?'Sandbox':'Preview only'}</Badge></div>
      <p>{!member?'Select a step to try a change. Edits last until you leave this page.':member.name+' · '+(dirty?'Unsaved edits':'Review the schedule below.')} No live messages are sent.</p>
      {failure && <ErrorState message={failure} onRetry={()=>retry(attempt+1)}/>}
      <div className="jump-to-preview"><button type="button" className="link-button" onClick={()=>{
        document.getElementById('group-preview')?.focus();
        document.getElementById('group-preview')?.scrollIntoView({block:'start'});
      }}>Jump to schedule and dry run</button></div>
      <div className="flow-path" inert={saving}>
        {node({title:'Invoice folders',kind:'folders',icon:FolderOpen,hint:scope.all_folders?'All folders':scope.folder_ids?.length?scope.folder_ids.length+' selected':'Choose the invoices to include'})}
        {node({title:'Find invoices due in three days',kind:'schedule',icon:CalendarClock,hint:rule.timezone+' · '+rule.steps[0]!.schedule.local_time})}
        {node({title:'Choose clients',kind:'clients',icon:Users,hint:scope.all_clients?'All eligible clients':scope.client_ids?.length || scope.client_group_ids?.length?
          (scope.client_ids?.length??0)+' clients · '+(scope.client_group_ids?.length??0)+' groups':'Individual clients or groups'})}
        {send(0)}
        {node({title:'Paid or responded?',kind:'decision',icon:GitBranch,hint:'Check verified payment and recorded replies'})}
        <div className="flow-branches">
          <div><b>Yes</b>{node({title:'Finish or review',kind:'finish',icon:CheckCheck,hint:'Verify settlement or review the reply'})}</div>
          <div><b>No recorded reply</b>{send(1)}{send(2)}
            {node({title:'Day 7 profile',kind:'records',icon:ReceiptText,index:7,hint:'View recorded activity'})}
            {send(3)}
            {node({title:'Day 30 profile',kind:'records',icon:ReceiptText,index:30,hint:'View recorded activity'})}
            {node({title:'No response after three attempts?',kind:'sms',icon:Phone,hint:'Owner SMS unavailable'})}
          </div>
        </div>
      </div>
    </div>
    <aside id="group-preview" tabIndex={-1} className="flow-preview" aria-label="Test this workflow">
      {member?.manage && <MailPrompt member={member}/>}
      {member?.manage && sandbox && <SavedWorkflows onBusy={setSaving} member={member} draft={draft} dirty={dirty} load={load}/>}
      {member?.manage && <Matches member={member} scope={scope} zone={rule.timezone} key={JSON.stringify(scope)+rule.timezone}/>}
      <SchedulePreview titleId="group-schedule" rule={rule}/>
      <Simulation includeReplies titleId="group-test" rule={rule}/>
      {!member && <p className="fine-print">Sign in with a business account to check matching invoices. Scheduling requires an approved sandbox connection.</p>}
    </aside>
    {editing && <NodeEditor item={editing} draft={draft} options={options} member={member} close={()=>edit(undefined)} save={change}/>}
  </div>;
}

function Selector({label,choices,selected,change}:{label:string;choices:Choice[];selected:string[];change:(ids:string[])=>void}) {
  if (!choices.length) return <p className="fine-print">No {label.toLowerCase()} available here.</p>;
  return <fieldset className="scope-list"><legend>{label}</legend>
    {choices.map(c=><label key={c.id}><input type="checkbox" checked={selected.includes(c.id)}
      disabled={selected.length>=100 && !selected.includes(c.id)}
      onChange={e=>change(e.target.checked?[...selected,c.id]:selected.filter(id=>id!==c.id))}/>{c.name}</label>)}
  </fieldset>;
}

function NodeEditor({item,draft,options,member,close,save}:{
  item:Node;draft:Draft;options:Options;member:Membership|undefined;close:()=>void;save:(next:Draft)=>void;
}) {
  const [value,setValue] = useState(draft);
  const {rule,scope} = value;
  const index = item.index ?? 0;
  const step = rule.steps[index];
  const editable = (!member || member.manage) && ['folders','schedule','clients','send','decision'].includes(item.kind);
  const setRule = (patch:Partial<Rule>) => setValue({...value,rule:{...rule,...patch}});
  const setStep = (patch:Partial<Rule['steps'][number]>) =>
    setRule({steps:rule.steps.map((s,i)=> i===index ? {...s,...patch}:s)});
  const select = (patch:Partial<Scope>) => setValue({...value,scope:{...scope,...patch}});
  return <Dialog open title={item.title} onClose={close} size="md">
    <form className="form-stack" onSubmit={e=>{e.preventDefault(); if (editable) {save(value);close();}}}>
      <fieldset className="node-fields" disabled={!editable && item.kind !== 'records'}>
        {item.kind==='folders' && <>
          <p>Only issued invoices within the selected scope can match.</p>
          <label><input type="checkbox" checked={scope.all_folders} onChange={e=>select({all_folders:e.target.checked,folder_ids:[]})}/> All folders</label>
          {!scope.all_folders && <Selector label="Folders" choices={options.folders} selected={scope.folder_ids??[]} change={folder_ids=>select({folder_ids})}/>}
        </>}
        {item.kind==='clients' && <>
          <p>Invoices matched through more than one group are counted once.</p>
          <label><input type="checkbox" checked={scope.all_clients} onChange={e=>select({all_clients:e.target.checked,client_ids:[],client_group_ids:[]})}/> All eligible clients</label>
          {!scope.all_clients && <>
            <Selector label="Clients" choices={options.clients} selected={scope.client_ids??[]} change={client_ids=>select({client_ids})}/>
            <Selector label="Client groups" choices={options.groups} selected={scope.client_group_ids??[]} change={client_group_ids=>select({client_group_ids})}/>
          </>}
        </>}
        {item.kind==='schedule' && <>
          <p>Look for invoices due in three days. The schedule preview uses local time, including daylight saving changes.</p>
          <label className="field">Workflow name<input required maxLength={80} pattern=".*\S.*" value={rule.name} onChange={e=>setRule({name:e.target.value})}/></label>
          <label className="field">Time zone<select value={rule.timezone} onChange={e=>setRule({timezone:e.target.value})}>
            {Array.from(new Set([...ZONES,rule.timezone,...(Intl.supportedValuesOf?.('timeZone') ?? [])])).map(z=><option key={z}>{z}</option>)}
          </select></label>
          <label className="field">Courtesy reminder time<input type="time" required value={step!.schedule.local_time} onChange={e=>setStep({schedule:{...step!.schedule,local_time:e.target.value}})}/></label>
          <label><input type="checkbox" checked={rule.policy.business_days_only} onChange={e=>setRule({policy:{...rule.policy,business_days_only:e.target.checked}})}/> Business days only</label>
        </>}
        {item.kind==='send' && step && <>
          <p>{timing[index]} · {rule.timezone}. This step follows the saved rule conditions.</p>
          <label className="field">Local time<input required type="time" value={step.schedule.local_time} onChange={e=>setStep({schedule:{...step.schedule,local_time:e.target.value}})}/></label>
          {step.clauses?.map((clause,n)=><label className="field" key={n}>Action for match {n+1}
            <select value={clause.then} onChange={e=>setStep({clauses:(step.clauses??[]).map((c,i)=>i===n?{...c,then:ACTIONS.find(a=>a.value===e.target.value)!.value}:c)})}>
              {ACTIONS.map(a=><option key={a.value} value={a.value}>{a.label}</option>)}
            </select></label>)}
          <label className="field">Otherwise<select value={step.otherwise} onChange={e=>setStep({otherwise:ACTIONS.find(a=>a.value===e.target.value)!.value})}>
            {ACTIONS.filter(a=>!a.value.startsWith('send_') || a.value===step.otherwise).map(a=><option key={a.value} value={a.value}>{a.label}</option>)}
          </select></label>
          <label className="field">Sandbox sender for this workflow<select disabled={!options.connections.length} value={value.connection_id??''} onChange={e=>setValue({...value,connection_id:e.target.value||null})}>
            <option value="">No connected sender</option>{options.connections.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
          </select></label>
          <p className="fine-print">Real email, attachments and fallback channels are unavailable. The server checks recipient eligibility before dispatch.</p>
        </>}
        {item.kind==='decision' && <>
          <p>Verified full payment ends collection. A recorded reply, dispute or pending proof needs review. A payment claim alone cannot settle an invoice. Partial payments reduce the outstanding amount.</p>
          <label className="field">Maximum sends, including courtesy<input type="number" min={1} max={10} required value={rule.policy.max_sends} onChange={e=>setRule({policy:{...rule.policy,max_sends:Number(e.target.value)}})}/></label>
          <p className="fine-print">Payment and reply checks are enforced by the service. Use Custom rules for additional conditions.</p>
        </>}
        {item.kind==='records' && (member?<ClientHistory member={member} clients={options.clients} day={index}/>:
          <p>Sign in to a business workspace to see day {index} records. A missing reply does not confirm email delivery.</p>)}
        {item.kind==='finish' && <p>Verified settlement closes the balance. A reply goes to review while an amount remains unpaid. Delivery, payments and collection history stay separate.</p>}
        {item.kind==='sms' && <><p>The courtesy message is excluded. Attempts fall on the due date, day 7 and day 30. Owner SMS requires a verified phone, confirmed policy and an approved provider.</p><Toggle label="Notify by SMS" checked={false} disabled onChange={()=>undefined}/></>}
      </fieldset>
      {editable && <><p className="fine-print">Changes apply to this draft only. Nothing is scheduled.</p>
        <div className="button-row stretch"><button type="button" className="button secondary" onClick={close}>Cancel</button>
          <button type="submit" className="button primary">Save changes</button></div></>}
    </form>
  </Dialog>;
}
