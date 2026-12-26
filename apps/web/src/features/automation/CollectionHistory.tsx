import {useEffect,useState,type ReactNode} from 'react';
import {CalendarClock,CircleAlert,CircleCheck,CirclePause,CircleStop,RefreshCw} from 'lucide-react';
import {Dialog} from '../../components/ui/Dialog';
import {Badge,EmptyState,Icon,Segmented,Toggle} from '../../components/ui/primitives';
import {groupRequest,memberships,workflows,type Membership} from './collection';
import {historyPage,holdText,needsReview,statusLabel,stepLabel,stepNeedsReview,type Entry,type Step} from './historyModel';
import {useOperation} from './useOperation';
import './collectionHistory.css';

const statusIcon={active:CalendarClock,held:CircleAlert,completed:CircleCheck,paused:CirclePause,stopped:CircleStop};

function moment(iso:string,zone:string) {
  return new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',
    minute:'2-digit',timeZone:zone,hourCycle:'h23'}).format(new Date(iso));
}

function recordedState(step:Step,status:Entry['status']) {
  if(status==='paused' && (step.state==='scheduled' || step.state==='retry_scheduled'))return 'Paused';
  return stepLabel[step.state];
}

function HistorySheet({entry,close}:{entry:Entry;close:()=>void}) {
  return <Dialog open title={entry.invoice_number} onClose={close}>
    <div className="record-details">
      <strong><bdi>{entry.workflow_name.trim() || 'Untitled plan'}</bdi> · v{entry.revision}</strong>
      <p className="fine-print">{statusLabel[entry.status]} · Recorded {moment(entry.recorded_at,entry.timezone)} · {entry.timezone}</p>
      {entry.hold?<p className="record-hold">{holdText[entry.hold]}</p>:<>
        <ol role="list" aria-label="Recorded reminders">
          {entry.steps.map(step=><li key={step.step_index}>
            <span><strong><bdi>{step.name.trim() || 'Step '+(step.step_index+1)}</bdi></strong><small>{moment(step.run_at,entry.timezone)}</small>
              {step.retry_at && <small>Retry · {moment(step.retry_at,entry.timezone)}</small>}</span>
            <Badge tone={stepNeedsReview(step)?'warning':'neutral'}>{recordedState(step,entry.status)}</Badge>
          </li>)}
        </ol>
        <p className="fine-print">These are scheduled times. A scheduled or accepted email still needs delivery confirmation.</p>
      </>}
      <button type="button" className="button secondary" onClick={close}>Done</button>
    </div>
  </Dialog>;
}

function HistoryRows({member}:{member:Membership}) {
  const [rows,setRows]=useState<Entry[]>();
  const [cursor,setCursor]=useState<string|null>(null);
  const [review,setReview]=useState(false);
  const [selected,select]=useState<Entry>();
  const {run,busy,error}=useOperation();
  const read=(filter:boolean,before:string|null=null)=>run(async signal=>{
    setReview(filter);
    select(undefined);
    if(!before){setRows(undefined);setCursor(null);}
    const params=new URLSearchParams({review_only:String(filter)});
    if(before)params.set('before',before);
    try {
      const result=await groupRequest(member,workflows+'/history?'+params,historyPage(before,filter),signal);
      if(signal.aborted)return;
      setRows(old=>before?[...(old??[]),...result.items]:result.items);
      setCursor(result.next_before);
    }catch(e){
      if(!signal.aborted){setRows(undefined);setCursor(null);}
      throw e;
    }
  });
  useEffect(()=>{void read(false);},[member]);
  return <section aria-label="Collection records" aria-busy={busy} className="collection-records card">
    <div className="record-toolbar">
      <span>Review only <Toggle checked={review} onChange={next=>void read(next)} label="Review only" disabled={busy}/></span>
      <button type="button" className="icon-button" aria-label="Refresh collections" onClick={()=>void read(review)} disabled={busy}>
        <Icon as={RefreshCw} size={18}/>
      </button>
    </div>
    {error && <p role="alert">{error}</p>}
    {rows?.map(row=>{
      const warning=needsReview(row);
      return <button type="button" key={row.id} className="record-row" data-state={warning?'review':row.status}
        aria-haspopup="dialog" disabled={busy} onClick={()=>select(row)}>
        <Icon as={warning?CircleAlert:statusIcon[row.status]} size={19}/>
        <span><strong><bdi>{row.invoice_number}</bdi></strong>
          <small><bdi>{row.workflow_name.trim() || 'Untitled plan'}</bdi> · v{row.revision}</small>
          <small>{moment(row.recorded_at,row.timezone)}</small></span>
        <Badge tone={warning?'warning':'neutral'}>{warning?'Review':statusLabel[row.status]}</Badge>
      </button>;
    })}
    {busy && <p role="status">Checking history…</p>}
    {rows?.length===0 && <EmptyState small live art={review?'happy':'curious'} title={review?'No collections need review':'No collections recorded yet'}/>}
    {cursor && <button type="button" className="button secondary" disabled={busy} onClick={()=>void read(review,cursor)}>Older collections</button>}
    {selected && <HistorySheet entry={selected} close={()=>select(undefined)}/>}
  </section>;
}

function ManagedCollections({owner}:{owner:string}) {
  const [choices,setChoices]=useState<Membership[]>();
  const [choice,setChoice]=useState('');
  const {run,busy,error}=useOperation();
  const load=()=>run(async signal=>{
    const available=await memberships(owner,signal);
    if(!signal.aborted)setChoices(available.filter(m=>m.manage && m.owner===owner));
  });
  useEffect(()=>{void load();},[owner]);
  const member=choices?.length===1?choices[0]:choices?.find(c=>c.id===choice);
  if(error)return <p role="alert">{error} <button type="button" className="link-button" onClick={()=>void load()}>Retry</button></p>;
  if(busy || !choices)return <p role="status">Checking workspace access…</p>;
  if(!choices.length)return <p>Collection history is available to business owners and admins.</p>;
  return <>
    <label className="field"><span className="field-label">History workspace</span><select value={member?.id??''} onChange={e=>setChoice(e.target.value)}>
      {choices.length>1 && <option value="">Choose a business</option>}
      {choices.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
    </select></label>
    {member && <HistoryRows key={member.id} member={member}/>}
  </>;
}

export default function CollectionHistory({owner,children}:{owner:string;children:ReactNode}) {
  const [tab,setTab]=useState<'collections'|'drafts'>('collections');
  const [visible,setVisible]=useState(!document.hidden);
  useEffect(()=>{
    const update=()=>setVisible(!document.hidden);
    const clear=()=>setVisible(false);
    document.addEventListener('visibilitychange',update);
    window.addEventListener('pagehide',clear);
    window.addEventListener('pageshow',update);
    return ()=>{
      document.removeEventListener('visibilitychange',update);
      window.removeEventListener('pagehide',clear);
      window.removeEventListener('pageshow',update);
    };
  },[]);
  return <div className="history-tabs">
    <Segmented label="History type" value={tab} onChange={setTab}
      options={[{value:'collections',label:'Collections'},{value:'drafts',label:'Recurring invoices'}]}/>
    {visible && (tab==='collections'?<>
      <p className="fine-print">Sandbox records · No live emails are sent.</p>
      <ManagedCollections owner={owner}/>
    </>:children)}
  </div>;
}
