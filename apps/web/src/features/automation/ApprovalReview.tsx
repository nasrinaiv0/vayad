import {useEffect,useState} from 'react';
import {ChevronDown} from 'lucide-react';
import {Dialog} from '../../components/ui/Dialog';
import {Icon} from '../../components/ui/primitives';
import {ApiError} from '../../lib/api';
import {clientLabels,isApproval,loadOptions,missingScope,workflows,type Approval,type Choice,type Membership,
  type Options,type Workflow,type groupRequest} from './collection';
import {channelLabel} from './channels';
import {dateLabel,describeCondition,labelFor} from './ruleModel';
import {useOperation} from './useOperation';

function ApprovalSchedule({rule}:{rule:Workflow['rule']}) {
  const {policy}=rule;
  // First matching action wins. A step can send at most once, even if
  // several conditions and its fallback would each allow an email.
  const sendingSteps=rule.steps.filter(step=>step.otherwise.startsWith('send_') ||
    step.clauses?.some(c=>c.then.startsWith('send_')));
  const cap=Math.min(policy.max_sends,sendingSteps.length);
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
              <span>{dateLabel(step.schedule)}<small>{clauses.length?labelFor(clauses[0]!.then):otherwise}
                {clauses.length>1 && ' +'+(clauses.length-1)}{step.channel && ' · '+channelLabel(step.channel)}</small></span>
              <Icon as={ChevronDown} size={16}/>
            </summary>
            <div>
              <strong>{step.name.trim() || 'Step '+(index+1)}</strong>
              {clauses.map((clause,i)=><p key={i}>{i>0 && 'Next · '}{describeCondition(clause.when)} · <b>{labelFor(clause.then)}</b></p>)}
              <p>{clauses.length?'Otherwise':'Every time'} · <b>{otherwise}</b></p>
            </div>
          </details>
        </li>;
      })}
    </ol>
    <p className="fine-print">{cap===0?'No reminder emails':<>Up to {cap} {cap===1?'email':'emails'} per invoice</>}
      {cap>1 && <> · At least {policy.min_spacing_hours} {policy.min_spacing_hours===1?'hour':'hours'} apart</>}
      {policy.business_days_only && ' · Weekdays only'}
      {policy.quiet_hours && ' · Quiet hours '+policy.quiet_hours.start+'–'+policy.quiet_hours.end}</p>
  </div>;
}

type Definition=Pick<Workflow,'scope'|'rule'|'connection_id'>;

export function ApprovalDetails({definition,options,known}:{definition:Definition;options:Options;known?:Choice[]}) {
  const {scope,connection_id,rule}=definition;
  const names=(choices:Choice[],ids:string[]=[])=>ids.map((id,index)=>
    <span key={id}>{index?', ':''}<bdi>{choices.find(c=>c.id===id)?.name??'Unavailable · '+id.slice(-8)}</bdi></span>);
  return <>
    <dl className="approval-scope">
      <dt>Folders</dt><dd>{scope.all_folders?'All folders':names(options.folders,scope.folder_ids)}</dd>
      {(scope.all_clients || !!scope.client_ids?.length) &&
        <><dt>Clients</dt><dd>{scope.all_clients?'All eligible clients':names(clientLabels(options.clients,known),scope.client_ids)}</dd></>}
      {!!scope.client_group_ids?.length &&
        <><dt>Client groups</dt><dd>{names(options.groups,scope.client_group_ids)}</dd></>}
      <dt>Sender</dt><dd><bdi>{options.connections.find(c=>c.id===connection_id)?.name??'Unavailable'}</bdi></dd>
    </dl>
    {!!scope.client_group_ids?.length && <p className="fine-print">Group membership can change before a collection starts.</p>}
    <ApprovalSchedule rule={rule}/>
  </>;
}

type Props={
  current:Workflow; known:Choice[]; refresh:()=>void; member:Membership; request:typeof groupRequest; close:()=>void;
  resume:(()=>void)|undefined; writing:boolean; writeError:string;
};

export function ApprovalReview({current,member,request,close,resume,writing,writeError,known,refresh}:Props) {
  const [changed,setChanged]=useState(false);
  const [review,setReview]=useState<{approval:Approval['approval'];options:Options}>();
  const {run,busy,error}=useOperation();
  const inspect=()=>run(async signal=>{
    setChanged(false);
    const result=await request(member,workflows+'/'+current.id+'/approval',isApproval,signal);
    if(signal.aborted)return;
    if(result.id!==current.id || result.revision!==current.revision ||
      result.active_revision!==current.active_revision || result.status!==current.status){
      setChanged(result.id===current.id);
      throw new ApiError('Workflow changed',409);
    }
    const {approval}=result;
    const options=await loadOptions(member,signal,true,approval.scope,approval.connection_id,'selected');
    if(!signal.aborted)setReview({approval,options});
  });
  useEffect(()=>{
    setReview(undefined);
    void inspect();
  },[current,member]);
  useEffect(()=>{
    const hide=()=>{if(document.hidden)close();};
    window.addEventListener('pagehide',close);
    document.addEventListener('visibilitychange',hide);
    return ()=>{
      window.removeEventListener('pagehide',close);
      document.removeEventListener('visibilitychange',hide);
    };
  },[close]);
  const missing=review && missingScope(review.options,review.approval.scope,review.approval.connection_id);
  const rule=review?.approval.rule;
  return <Dialog open title={resume?'Resume schedule?':'Approved schedule'} busy={writing} onClose={close}>
    <div className="form-stack">
      {busy && <p role="status">Checking the approved schedule…</p>}
      {error && <p role="alert">{changed ? <>The saved workflow changed.{' '}
        <button type="button" className="link-button" disabled={writing} onClick={refresh}>Check latest version</button>
      </> : <>{error} <button type="button" className="link-button" onClick={()=>void inspect()}>Retry</button></>}</p>}
      {review && rule && !busy && <>
        <div>
          <strong><bdi>{rule.name.trim() || 'Untitled workflow'}</bdi> · Approved v{review.approval.revision}</strong>
          <p className="fine-print"><bdi>{member.name}</bdi> · {new Intl.DateTimeFormat('en-GB',{
            day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:rule.timezone,
          }).format(new Date(review.approval.approved_at))} · {rule.timezone}</p>
        </div>
        {current.revision!==current.active_revision &&
          <p>Saved v{current.revision} is a newer draft. It hasn’t been approved.</p>}
        <p>{current.status==='stopped' ? 'Stopped. This approval is kept for reference.' :
          current.status==='paused' ? 'New collections use this schedule after you resume.' :
          'New collections use this schedule.'}</p>
        <ApprovalDetails definition={review.approval} options={review.options} known={known}/>
        {missing && <p role="alert">A folder, recipient or sender is unavailable.{resume && ' Check access before resuming.'}</p>}
        {resume && <p><strong>Resume this sandbox workflow?</strong> Earlier versions can resume with their original recipients and rules. Review holds stay in place.</p>}
      </>}
      {writeError && <p role="alert">{writeError}</p>}
      <div className="button-row stretch">
        <button type="button" className="button secondary" disabled={writing} onClick={close}>{resume?'Cancel':'Done'}</button>
        {resume && <button type="button" className="button primary" onClick={resume}
          disabled={busy||writing||!!error||!review||missing}>Confirm resume</button>}
      </div>
    </div>
  </Dialog>;
}
