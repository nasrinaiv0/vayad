import {useState} from 'react';
import {CalendarClock, GitBranch} from 'lucide-react';
import {Dialog} from '../../components/ui/Dialog';
import {Badge, Icon} from '../../components/ui/primitives';
import {formatDate,formatInstant,formatMinor} from '../../lib/format';
import {candidatePage,collectionPath,completeScope,groupRequest,leadDays,matchLabel,type Candidate,type Membership,
  type Rule,type Scope,type TimedMatch} from './collection';
import {labelFor} from './ruleModel';
import {useOperation} from './useOperation';

function localDate(zone:string) {
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
  return ['year','month','day'].map(name=>parts.find(p=>p.type===name)?.value).join('-');
}

function hasForecast(row:Candidate):row is TimedMatch {
  return !!row.forecast?.simulation;
}

export function InvoiceForecast({row,zone}:{row:TimedMatch;zone:string}) {
  const {forecast}=row;
  const hold=forecast.discovery_hold;
  return <div className="invoice-forecast">
    <div>
      <p className="field-label">Outstanding · {row.invoice_number}</p>
      <strong className="match-balance">{formatMinor(row.currency,row.outstanding_minor,{cents:true})}</strong>
      <Badge tone={forecast.reply_observed?'warning':'neutral'}>{forecast.payment_status==='partially_paid'?'Partly paid':'Unpaid'}</Badge>
      <p className="fine-print">Issued {formatDate(forecast.issue_date)} · Due {formatDate(row.due_date)}</p>
    </div>
    {hold && <p className="match-hold">{hold==='missed_date'?
      'The start date has passed. Review this invoice before following up.':
      hold==='missing_facts'?'Check the recipient or extension details before choosing a follow-up.':
      'These reminders can’t run on these dates. Check their timing and spacing.'}</p>}
    {forecast.reply_observed && <p className="match-hold">Reply recorded. Review this invoice before sending another reminder.</p>}
    {!hold && <ol className="match-timeline">
      {forecast.occurrences.map((occurrence,i)=>{
        const result=forecast.simulation[i]!;
        const sends=result.action.startsWith('send_') && !result.blocked_by_safety;
        return <li key={occurrence.step_index}>
          <span><strong>{occurrence.step_name}</strong><small>{formatInstant(occurrence.local,zone)}</small>
            <small>{result.blocked_by_safety||labelFor(result.action)}</small>
            {occurrence.note && <small>{occurrence.note}</small>}
          </span>
          <Badge tone={sends?'positive':'neutral'}>{sends?'Would send':'No email'}</Badge>
        </li>;
      })}
    </ol>}
    <p className="fine-print">{zone} · Preview only. {!hold && 'Assumes a connected sender and no further changes. '}Nothing is scheduled.</p>
  </div>;
}

type MatchProps={
  member:Membership;scope:Scope;rule:Rule;trace:(row:TimedMatch)=>void;clear:()=>void;
};

export function Matches({epoch,...props}:MatchProps & {epoch:number}) {
  // Keep the selected date in the editor. Remount only the lookup and its
  // invoice results when returning to the app or switching automation tabs.
  const [date,setDate]=useState<string>();
  return <MatchLookup key={epoch} {...props} chosenDate={date} setDate={setDate}/>;
}

function MatchLookup({member,scope,rule,trace,clear,chosenDate,setDate}:MatchProps & {
  chosenDate:string|undefined;setDate:(date:string)=>void;
}) {
  // The implicit date belongs to this lookup, while a date the user chose
  // belongs to the editor. Keep every page on the original calendar day.
  const [lookupDate,pinDate]=useState<string>();
  const date=chosenDate??lookupDate??localDate(rule.timezone);
  const [rows,setRows]=useState<Candidate[]>();
  const [selected,select]=useState<TimedMatch>();
  const [cursor,setCursor]=useState<string|null>(null);
  const {busy,run,error}=useOperation();
  const reset=()=>{setRows(undefined);setCursor(null);select(undefined);clear();};
  const preview=(after:string|null)=>run(async signal=>{
    if(!after) {
      reset();
      pinDate(date);
    }
    try {
      const result=await groupRequest(member,collectionPath+'/preview',candidatePage(rule,scope,date),signal,'POST',
        {...scope,as_of:date,limit:25,...(after?{after}:{}),rule});
      if(signal.aborted)return;
      const merged=new Map((after?rows??[]:[]).map(row=>[row.invoice_id,row]));
      for(const row of result.items)merged.set(row.invoice_id,row);
      setRows([...merged.values()]);
      setCursor(result.next_after);
    } catch (error) {
      if(!signal.aborted) {
        reset();
        pinDate(undefined);
      }
      throw error;
    }
  });
  return <section className="card panel-card matches" aria-busy={busy}>
    <h3>Matching invoices</h3>
    <label className="field"><span className="field-label">Check from ({rule.timezone})</span><input type="date" value={date} disabled={busy}
      min="1900-01-01" max="9999-12-28" onChange={e=>{reset();setDate(e.target.value);}}/></label>
    <p className="fine-print">{completeScope(scope)?`Check invoices due ${leadDays(rule)} days later. Nothing will be scheduled.`:'Choose invoice folders and clients first.'}</p>
    <button className="button secondary" disabled={!completeScope(scope)||busy||!date} onClick={()=>void preview(null)}>{busy?'Checking…':'Preview matches'}</button>
    {error && <p role="alert">{error}</p>}
    {rows && <p role="status">{rows.length?rows.length+(rows.length===1?' match':' matches')+' shown':'No matching invoices.'}</p>}
    {rows?.map(row=>hasForecast(row)?
      <button type="button" key={row.invoice_id} className="matched-invoice" onClick={()=>select(row)} aria-haspopup="dialog">
        <span><strong><span className="visually-hidden">Preview </span>{row.invoice_number}</strong>
          <small>{matchLabel(row)} · Due {formatDate(row.due_date,'short')}</small>
        </span>
        <strong>{formatMinor(row.currency,row.outstanding_minor,{cents:true})}</strong><Icon as={CalendarClock} size={18}/>
      </button>:
      <p key={row.invoice_id}>{row.invoice_number} · {formatDate(row.due_date)} · {formatMinor(row.currency,row.outstanding_minor)} outstanding</p>)}
    {cursor && <button className="button secondary" disabled={busy} onClick={()=>void preview(cursor)}>More invoices</button>}
    {selected && <Dialog open title="Invoice schedule" size="md" onClose={()=>select(undefined)}>
      <div className="form-stack">
        <InvoiceForecast row={selected} zone={rule.timezone}/>
        <button type="button" className="button primary" onClick={()=>{select(undefined);trace(selected);}}>
          <Icon as={GitBranch} size={18}/>Show on map
        </button>
      </div>
    </Dialog>}
  </section>;
}
