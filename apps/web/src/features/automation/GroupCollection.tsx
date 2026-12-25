import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {CollectionMap, type ClientIntent, type Recipient} from './CollectionMap';
import {MailPrompt} from '../mail/MailPrompt';
import {Building2, CalendarClock, CheckCheck, ChevronDown, ChevronRight, FolderOpen, GitBranch, History, Mail, Phone, ReceiptText, ShieldCheck, Users, X, type LucideIcon} from 'lucide-react';
import {Dialog} from '../../components/ui/Dialog';
import {Badge, ErrorState, Icon, SwitchRow, Toggle} from '../../components/ui/primitives';
import {PanelSkeleton} from '../../components/ui/Skeletons';
import {usePlanRequest} from '../../lib/planRequest';
import {useWorkspaceData} from '../../lib/workspace';
import {ACTIONS, dateLabel, describeCondition} from './ruleModel';
import {isCollectionRule} from './ruleValidation';
import {ZONES} from './AutomationStudio';
import {PreviewPanels, SCENARIOS, useWorkflowPreview, type Outcome, type Scenario} from './WorkflowPreview';
import {MoreChoices, ScopePicker, type ChoiceSource, type LoadChoices} from './ScopePicker';
import {appendChoices, choicePage, clientLabels, collectionPath, emptyOptions, emptyScope, loadOptions, matchLabel, memberships, message,
  type Membership, type Options, type Rule, type Scope, type TimedMatch, type Workflow} from './collection';
import {ClientHistory, SavedWorkflows} from './WorkspaceControls';
import {InvoiceForecast, Matches} from './Matches';

export type Draft = {rule:Rule; scope:Scope; connection_id:string|null};

function sameDraft(a:Draft,b:Draft) {
  // Folder and recipient order have no effect on enrollment. Clause order does.
  const same=(left:string[]=[],right:string[]=[])=>{
    const ids=new Set(left);
    return ids.size===right.length && right.every(id=>ids.has(id));
  };
  return a.connection_id===b.connection_id && a.scope.all_clients===b.scope.all_clients &&
    a.scope.all_folders===b.scope.all_folders && same(a.scope.client_ids,b.scope.client_ids) &&
    same(a.scope.client_group_ids,b.scope.client_group_ids) && same(a.scope.folder_ids,b.scope.folder_ids) &&
    (a.rule===b.rule || JSON.stringify(a.rule)===JSON.stringify(b.rule));
}
type Node = {title:string; hint:string; icon:LucideIcon; kind:'folders'|'schedule'|'clients'|'send'|'decision'|'records'|'finish'|'sms'; index?:number; clientIntent?:ClientIntent; recipient?:Recipient|undefined};

export function GroupCollection({owner}:{owner:string|null}) {
  const request = usePlanRequest();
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
    request(collectionPath+'/template',isCollectionRule,signal).then(rule => { if (!signal.aborted) setTemplate(rule); })
      .catch(() => { if (!signal.aborted) setError('Could not load the collection schedule.'); });
    if (owner) void memberships(owner,signal).then(rows => { if (!signal.aborted) setBusinesses(rows); })
      .catch(e => { if (!signal.aborted) setAccess(message(e)); });
    return () => controller.abort();
  },[owner,attempt,request]);
  if (error) return <ErrorState message={error} onRetry={() => retry(attempt+1)}/>;
  if (!template) return <PanelSkeleton rows={5} label="Loading collection schedule"/>;
  const member = businesses.find(b => b.id === business && b.owner === owner);
  return <>
    {access && <ErrorState message={access} onRetry={() => retry(attempt+1)}/>}
    <Editor key={member?.id ?? 'unassigned'} template={template} member={member}
      businesses={businesses} switchBusiness={setBusiness}
      sandbox={capabilities?.group_collection_sandbox_configured === true}/>
  </>;
}

function Editor({template,member,sandbox,businesses,switchBusiness}:{
  template:Rule;member:Membership|undefined;sandbox:boolean;businesses:Membership[];switchBusiness:(id:string)=>void;
}) {
  const [initial]=useState<Draft>({rule:template,scope:emptyScope,connection_id:null});
  const [draft,update] = useState(initial);
  const [switchTo,requestSwitch]=useState<string>();
  const [editing,edit] = useState<Node>();
  const [resolved,setResolved] = useState<{
    member:Membership; selection:Workflow|null; attempt:number; sandbox:boolean; options:Options;
  }>();
  const [savedSelection,setSavedSelection] = useState<Workflow|null>(null);
  const dirty=useMemo(()=>!sameDraft(draft,savedSelection??initial),[draft,savedSelection,initial]);
  const [failure,setFailure] = useState('');
  const [attempt,retry] = useState(0);
  // Never reuse a previous revision's choices while a fresh lookup is pending or unavailable.
  const optionsReady=!!resolved && resolved.member===member && resolved.selection===savedSelection &&
    resolved.attempt===attempt && resolved.sandbox===sandbox && !failure;
  const options=optionsReady ? resolved.options : emptyOptions;
  const displayOptions=useMemo(()=>({...options,clients:clientLabels(options.clients)}),[options]);
  const writable = !member || member.manage;
  const loadChoices:LoadChoices=async(kind,signal)=>{
    const offset=options.next[kind];
    if(!member || !optionsReady || offset===undefined)return;
    const page=await choicePage(member,kind,offset,signal);
    if(signal.aborted)return;
    setResolved(old=>{
      if(!old || old.member!==member || old.selection!==savedSelection || old.attempt!==attempt ||
        old.sandbox!==sandbox || old.options.next[kind]!==offset)return old;
      return {...old,options:appendChoices(old.options,kind,page)};
    });
  };
  const [saving,setSaving] = useState(false);
  const {rule,scope} = draft;
  const preview = useWorkflowPreview(rule);
  const [match,setMatch]=useState<TimedMatch>();
  const [matchEpoch,expireMatches]=useState(0);
  const canvas=useRef<HTMLDivElement>(null);
  const clearMatch=()=>setMatch(undefined);
  const expire=useCallback(()=>{setMatch(undefined);expireMatches(n=>n+1);},[]);
  useEffect(()=>{
    // Clear read-only invoice evidence and abort any pending page on hide.
    // Edits to the workflow itself remain in the editor.
    const hide=()=>{if(document.hidden)expire();};
    window.addEventListener('pagehide',expire);
    document.addEventListener('visibilitychange',hide);
    return ()=>{
      window.removeEventListener('pagehide',expire);
      document.removeEventListener('visibilitychange',hide);
      // React Activity disconnects effects while preserving the editor. A
      // calendar check from the previous visit must not reappear on return.
      expire();
    };
  },[expire]);
  const trace=(row:TimedMatch)=>{
    setMatch(row);
    requestAnimationFrame(()=>{
      canvas.current?.focus({preventScroll:true});
      canvas.current?.scrollIntoView({block:'center'});
    });
  };
  const [testing,setTesting] = useState<'paid'|'review'>();
  useEffect(() => {
    if (!member) return;
    const controller = new AbortController();
    setFailure('');
    loadOptions(member, controller.signal, sandbox, savedSelection?.scope??emptyScope, savedSelection?.connection_id??null)
      .then(options => {
        if (!controller.signal.aborted) setResolved({member,selection:savedSelection,attempt,sandbox,options});
      })
      .catch(e=>{if (!controller.signal.aborted) setFailure(message(e));});
    return () => controller.abort();
  },[member,attempt,sandbox,savedSelection]);
  const load = (record:Workflow|null) => {
    setSavedSelection(record);
    expire();
    update(record ? {rule:record.rule,scope:record.scope,connection_id:record.connection_id} : initial);
  };
  const change = (next:Draft) => {
    if(!sameDraft(next,draft)){expire();update(next);}
  };
  const node = (item:Node) => <button type="button" className={'flow-node flow-'+item.kind} aria-haspopup="dialog" onClick={()=>edit(item)}>
    <span><Icon as={item.icon} size={19}/></span>
    <span><strong>{item.title}</strong><small>{item.hint}</small></span>
    <Icon as={ChevronRight} size={17}/>
  </button>;
  const send = (i:number):Node => {
    const step = rule.steps[i]!;
    const action = step.clauses?.[0]?.then ?? step.otherwise;
    return {title:step.name.trim() || 'Step '+(i+1),kind:'send',index:i,icon:Mail,
      hint:dateLabel(step.schedule)+' · '+step.schedule.local_time+' · '+ACTIONS.find(a=>a.value===action)?.label};
  };
  const testPath = (path:Outcome) => {
    if(path==='outstanding') edit(send(3));
    else setTesting(path);
  };
  return <div className="collection-layout">
    <div className="flow-canvas" ref={canvas} tabIndex={-1}>
      <div className="flow-title">
        {!!businesses.length && <label className="field map-workspace">
          <Icon as={Building2} size={18}/>
          <select aria-label="Business workspace" value={member?.id??''} disabled={saving} onChange={e=>{
            if(dirty)requestSwitch(e.target.value);
            else switchBusiness(e.target.value);
          }}>
            <option value="">Choose a business</option>
            {businesses.map(b=><option key={b.id} value={b.id}>{b.name}{b.manage?'':' · Read only'}</option>)}
          </select>
        </label>}
        <h2 className={!businesses.length?'':rule.name===template.name && !savedSelection?'visually-hidden':'map-name'}>{rule.name.trim() || 'Untitled workflow'}</h2>
        <Badge tone="accent">{!writable?'Read only':member && sandbox?'Sandbox':'Preview only'}</Badge>
      </div>
      {failure && <ErrorState message={failure} onRetry={()=>retry(attempt+1)}/>}
      <CollectionMap rule={rule} scope={scope} options={displayOptions} busy={saving} matchedClient={match?.client_id}
        held={!!match?.forecast.discovery_hold}
        folders={()=>edit({title:'Invoice folders',kind:'folders',icon:FolderOpen,hint:''})}
        reminder={index=>edit(index===0 ? {title:'3 days before',kind:'schedule',icon:CalendarClock,hint:''}:send(index))}
        clients={(clientIntent,recipient)=>edit({title:recipient?.name ?? (clientIntent==='groups'?'Choose groups':clientIntent==='all'?'All clients':'Choose clients'),
          kind:'clients',icon:Users,hint:'',clientIntent,recipient})}
        decision={()=>edit({title:'Check payment & replies',kind:'decision',icon:GitBranch,hint:''})}
        testPath={testPath} results={match?.forecast.simulation??preview.forecast?.simulation}/>
      {match?<button type="button" className="match-trace" onClick={clearMatch}>
        <span className="visually-hidden">Exit preview for </span>
        <bdi>{match.invoice_number}</bdi> · {matchLabel(match)} <Icon as={X} size={15}/>
      </button>:<p className="map-note" aria-live="polite"><Icon as={ShieldCheck} size={16}/><span>{member && dirty && 'Unsaved edits · '}
        {preview.loading?'Checking schedule…':preview.error?'Check the schedule below':preview.test.label+' preview'} · No live messages are sent.</span></p>
      }
    </div>
    <aside id="group-preview" tabIndex={-1} className="flow-preview" aria-label="Test this workflow">
      {match && <section className="card panel-card">
        <InvoiceForecast row={match} zone={rule.timezone}/>
        <button type="button" className="button secondary" onClick={clearMatch}>Return to test dates</button>
      </section>}
      <section className="card map-follow-up" inert={saving}>
        <details>
          <summary>
            <span className="follow-up-icon"><Icon as={History} size={19}/></span>
            <span><strong>Activity and delivery</strong><small>What happens after the reminders</small></span>
            <Icon as={ChevronDown} size={18}/>
          </summary>
          {node({title:'Finish or review',kind:'finish',icon:CheckCheck,hint:'Settlement and reply checks'})}
          {node({title:'Day 7 profile',kind:'records',icon:ReceiptText,index:7,hint:'View recorded activity'})}
          {node({title:'Day 30 profile',kind:'records',icon:ReceiptText,index:30,hint:'View recorded activity'})}
          {node({title:'No response after three attempts?',kind:'sms',icon:Phone,hint:'Owner SMS unavailable'})}
        </details>
      </section>
      {member?.manage && <MailPrompt member={member}/>}
      {member?.manage && sandbox && <SavedWorkflows optionsReady={optionsReady} options={options} forecastReady={!!preview.forecast}
        onBusy={setSaving} expire={expire} member={member} draft={draft} dirty={dirty} load={load}/>}
      {member?.manage && <Matches member={member} scope={scope} rule={rule} epoch={matchEpoch}
        key={[savedSelection?.id,savedSelection?.revision,rule.timezone].join('/')}
        trace={trace} clear={clearMatch}/>}
      {!match && <PreviewPanels group preview={preview}/>}
      {!member && <p className="fine-print">Choose a business workspace to check eligible invoices. Live sending is unavailable.</p>}
    </aside>
    {switchTo!==undefined && <Dialog open title="Switch workspace?" size="sm" onClose={()=>requestSwitch(undefined)}>
      <p>Switching will discard your unsaved changes to <bdi>{rule.name}</bdi>.</p>
      <div className="button-row stretch">
        <button type="button" className="button secondary" onClick={()=>requestSwitch(undefined)}>Keep editing</button>
        <button type="button" className="button primary" disabled={saving} onClick={()=>switchBusiness(switchTo)}>Discard and switch</button>
      </div>
    </Dialog>}
    {testing && <OutcomeTest path={testing} scenario={preview.test.value} close={()=>setTesting(undefined)} apply={scenario=>{
      clearMatch();
      preview.selectScenario(scenario);
      setTesting(undefined);
    }}/>}
    {editing && <NodeEditor item={editing} draft={draft} source={{options:displayOptions,loadChoices}} member={member}
      close={()=>edit(undefined)} save={change} testUnpaid={editing.index===3 && (match || preview.test.value!=='unpaid')
        ?()=>{clearMatch();preview.selectScenario('unpaid');edit(undefined);}:undefined}/>}
  </div>;
}

// Only the preview scenario changes here. A simulated payment cannot change
// an invoice's ledger, and a reply must never be treated as a payment.
function OutcomeTest({path,scenario,close,apply}:{
  path:'paid'|'review'; scenario:Scenario; close:()=>void; apply:(scenario:Scenario)=>void;
}) {
  const review=SCENARIOS.filter(s=>!['unpaid','paid','partial'].includes(s.value));
  const [selected,select]=useState<Scenario>(path==='paid'?'paid':review.some(s=>s.value===scenario)?scenario:'reply');
  return <Dialog open title={path==='paid'?'Paid in full':'Needs review'} onClose={close} size="sm">
    <div className="form-stack">
      {path==='paid'?<p>Verified payment clears the balance and stops collection reminders. A partial payment leaves the remaining amount due.</p>:<>
        <label className="field">Reason for review
          <select value={selected} onChange={e=>select(review.find(s=>s.value===e.target.value)?.value??'reply')}>
            {review.map(s=><option value={s.value} key={s.value}>{s.label}</option>)}
          </select>
        </label>
        <p>Hold reminders while you review this invoice. A reply or receipt alone cannot mark it paid.</p>
      </>}
      <p className="fine-print">Preview only. This won’t change invoices or send messages.</p>
      <div className="button-row stretch">
        <button type="button" className="button secondary" onClick={close}>Cancel</button>
        <button type="button" className="button primary" onClick={()=>apply(selected)}>Test this path</button>
      </div>
    </div>
  </Dialog>;
}

function NodeEditor({item,draft,source,member,close,save,testUnpaid}:{
  item:Node;draft:Draft;source:ChoiceSource;member:Membership|undefined;close:()=>void;save:(next:Draft)=>void;
  testUnpaid:(()=>void)|undefined;
}) {
  const {options}=source;
  const [value,setValue] = useState<Draft>(()=> item.clientIntent==='all' && (!member || member.manage) ?
    {...draft,scope:{...draft.scope,all_clients:true}} : draft);
  const {rule,scope} = value;
  const index = item.index ?? 0;
  const step = rule.steps[index];
  const editable = (!member || member.manage) && ['folders','schedule','clients','send','decision'].includes(item.kind);
  const setRule = (patch:Partial<Rule>) => setValue({...value,rule:{...rule,...patch}});
  const setStep = (patch:Partial<Rule['steps'][number]>) =>
    setRule({steps:rule.steps.map((s,i)=> i===index ? {...s,...patch}:s)});
  const select = (patch:Partial<Scope>) => setValue({...value,scope:{...scope,...patch}});
  const recipient = item.recipient;
  const recipientKey = recipient?.group ? 'client_group_ids' : 'client_ids';
  const included = scope[recipientKey] ?? [];
  const people = <ScopePicker kind="clients" source={source} selected={scope.client_ids??[]} change={client_ids=>select({client_ids})}/>;
  const groups = <ScopePicker kind="groups" source={source} selected={scope.client_group_ids??[]} change={client_group_ids=>select({client_group_ids})}/>;
  // Keep individual choices while All is checked so an accidental toggle
  // can be undone. Only send a single, unambiguous scope to the server.
  const apply=()=>{
    if(!editable)return;
    const next={...scope};
    if(scope.all_clients){next.client_ids=[];next.client_group_ids=[];}
    if(scope.all_folders)next.folder_ids=[];
    save({...value,scope:next});
    close();
  };
  return <Dialog open title={item.title} onClose={close} size="md">
    <form className="form-stack" onSubmit={e=>{e.preventDefault(); apply();}}>
      <fieldset className="node-fields" disabled={!editable && item.kind !== 'records'}>
        {item.kind==='folders' && <>
          <p>Select folders with issued invoices.</p>
          <SwitchRow label="All folders" checked={scope.all_folders} onChange={all_folders=>select({all_folders})}/>
          {!scope.all_folders && <ScopePicker kind="folders" source={source} selected={scope.folder_ids??[]} change={folder_ids=>select({folder_ids})}/>}
        </>}
        {item.kind==='clients' && recipient && <>
          <p>Choose whether to include this {recipient.group?'group':'client'} in this workflow.</p>
          <SwitchRow label={recipient.name} checked={included.includes(recipient.id)}
            onChange={on=>select({[recipientKey]:on?[...included,recipient.id]:included.filter(id=>id!==recipient.id)})}>
            <bdi>{recipient.name}</bdi>
          </SwitchRow>
          <p className="fine-print">This only changes this selection. A client can still be included through another group.</p>
        </>}
        {item.kind==='clients' && !recipient && <>
          <p>{item.clientIntent==='groups' ? 'Select groups to include their clients. Each invoice is counted once.' :
            'Choose who to include. Each invoice is counted once.'}</p>
          <SwitchRow label="All eligible clients" checked={scope.all_clients} onChange={all_clients=>select({all_clients})}/>
          {!scope.all_clients && <>
            {item.clientIntent==='groups' ? groups : people}
            {item.clientIntent==='groups' ? people : groups}
          </>}
        </>}
        {item.kind==='schedule' && <>
          <p>Set the first reminder. All reminders use this time zone.</p>
          <label className="field">Workflow name<input required maxLength={80} pattern=".*\S.*" value={rule.name} onChange={e=>setRule({name:e.target.value})}/></label>
          <label className="field">Time zone<select value={rule.timezone} onChange={e=>setRule({timezone:e.target.value})}>
            {Array.from(new Set([...ZONES,rule.timezone,...(Intl.supportedValuesOf?.('timeZone') ?? [])])).map(z=><option key={z}>{z}</option>)}
          </select></label>
          <label className="field">Courtesy reminder time<input type="time" required value={step!.schedule.local_time} onChange={e=>setStep({schedule:{...step!.schedule,local_time:e.target.value}})}/></label>
          <SwitchRow label="Business days only" checked={rule.policy.business_days_only} onChange={business_days_only=>setRule({policy:{...rule.policy,business_days_only}})}/>
        </>}
        {(item.kind==='send' || item.kind==='schedule') && step && <>
          <label className="field">Reminder name<input required maxLength={80} pattern=".*\S.*" value={step.name} onChange={e=>setStep({name:e.target.value})}/></label>
          {item.kind==='send' && <>
            <p>{dateLabel(step.schedule)} · {rule.timezone}. Full payment stops reminders.</p>
            <label className="field">Local time<input required type="time" value={step.schedule.local_time} onChange={e=>setStep({schedule:{...step.schedule,local_time:e.target.value}})}/></label>
          </>}
          {step.clauses?.map((clause,n)=><label className="field" key={n}>{describeCondition(clause.when)}
            <select value={clause.then} onChange={e=>setStep({clauses:(step.clauses??[]).map((c,i)=>i===n?{...c,then:ACTIONS.find(a=>a.value===e.target.value)!.value}:c)})}>
              {ACTIONS.map(a=><option key={a.value} value={a.value}>{a.label}</option>)}
            </select></label>)}
          <label className="field">If there’s no match<select value={step.otherwise} onChange={e=>setStep({otherwise:ACTIONS.find(a=>a.value===e.target.value)!.value})}>
            {ACTIONS.filter(a=>!a.value.startsWith('send_') || a.value===step.otherwise).map(a=><option key={a.value} value={a.value}>{a.label}</option>)}
          </select></label>
          {(!!options.connections.length || !!value.connection_id) && <label className="field">Test sender for this workflow<select value={value.connection_id??''} onChange={e=>setValue({...value,connection_id:e.target.value||null})}>
            {value.connection_id && !options.connections.some(c=>c.id===value.connection_id) &&
              <option value={value.connection_id} disabled>Unavailable sender</option>}
            <option value="">No connected sender</option>{options.connections.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
          </select></label>}
          <MoreChoices kind="connections" source={source}/>
        </>}
        {item.kind==='decision' && <>
          <p>Verified full payment ends collection. A recorded reply, dispute or pending proof needs review. A payment claim alone cannot settle an invoice. Partial payments reduce the outstanding amount.</p>
          <label className="field">Maximum sends, including courtesy<input type="number" min={1} max={10} required value={rule.policy.max_sends} onChange={e=>setRule({policy:{...rule.policy,max_sends:Number(e.target.value)}})}/></label>
          <p className="fine-print">Payment and reply checks are enforced by the service. Use Custom rules for additional conditions.</p>
        </>}
        {item.kind==='records' && (member?<><ClientHistory member={member} clients={options.clients} day={index}/><MoreChoices kind="clients" source={source}/></>:
          <p>Sign in to a business workspace to see day {index} records. A missing reply does not confirm email delivery.</p>)}
        {item.kind==='finish' && <p>Verified settlement closes the balance. A reply goes to review while an amount remains unpaid. Delivery, payments and collection history stay separate.</p>}
        {item.kind==='sms' && <><p>The courtesy message is excluded. Attempts fall on the due date, day 7 and day 30. Owner SMS requires a verified phone, confirmed policy and an approved provider.</p><Toggle label="Notify by SMS" checked={false} disabled onChange={()=>undefined}/></>}
      </fieldset>
      {testUnpaid && value===draft && <button type="button" className="button secondary" onClick={testUnpaid}>
        Test unpaid path
      </button>}
      {editable && <><p className="fine-print">Draft only. No messages will be sent.</p>
        <div className="button-row stretch"><button type="button" className="button secondary" onClick={close}>Cancel</button>
          <button type="submit" className="button primary">Save changes</button></div></>}
    </form>
  </Dialog>;
}
