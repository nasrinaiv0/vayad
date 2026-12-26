import {isArrayOf,isInt,isObject,type Guard} from '../../lib/api';
import type {components} from '../../schema';
import {RULE_LIMITS} from './ruleModel';

type Schema=components['schemas'];
export type Entry=Schema['CollectionHistoryEntry'];
export type Step=Schema['CollectionHistoryStep'];
type Page=Schema['CollectionHistoryPage'];

export const stepLabel:Record<Step['state'],string>={
  scheduled:'Scheduled',leased:'Processing',dispatch_pending:'Sending',retry_scheduled:'Retry scheduled',
  provider_accepted:'Accepted',delivered:'Delivered',bounced:'Bounced',unknown:'Outcome unknown',
  skipped:'Skipped',cancelled:'Cancelled',failed:'Failed',dead_letter:'Retries exhausted',
  completed:'Completed',review:'Review requested',
};
export const statusLabel:Record<Entry['status'],string>={
  active:'Active',paused:'Paused',stopped:'Stopped',completed:'Completed',held:'Start held',
};
export const holdText:Record<NonNullable<Entry['hold']>,string>={
  missed_date:'The start date passed before the workflow could begin. No reminders were scheduled.',
  invalid_schedule:'The timing or spacing didn’t work for this invoice. No reminders were scheduled.',
  schedule_review:'This invoice was held for review before reminders could start.',
};
export const stepNeedsReview=(step:Step)=>['failed','unknown','bounced','dead_letter','review'].includes(step.state);
export const needsReview=(entry:Entry)=>entry.hold!==null || entry.steps.some(stepNeedsReview);

// The service accepts legacy space-only names. Do not discard the other
// records on the page or change the approved rule to substitute a label.
const name=(v:unknown)=>typeof v==='string' && v.length>0 && Array.from(v).length<=80;
const cursor=(v:unknown):v is string=>typeof v==='string' && /^[1-9]\d{0,18}$/.test(v) && BigInt(v)<=9223372036854775807n;
const instant=(v:unknown)=>typeof v==='string' && /(?:Z|[+-]\d\d:\d\d)$/.test(v) && Number.isFinite(Date.parse(v));
function isStep(s:unknown):s is Step {
  return isObject(s) && isInt(s.step_index) && s.step_index>=0 && s.step_index<RULE_LIMITS.steps && name(s.name) &&
    typeof s.state==='string' && Object.hasOwn(stepLabel,s.state) && instant(s.run_at) &&
    (s.state==='retry_scheduled'?instant(s.retry_at):s.retry_at===null);
}
function isEntry(row:unknown):row is Entry {
  if(!isObject(row) || !cursor(row.id) || !instant(row.recorded_at) || typeof row.invoice_number!=='string' || !row.invoice_number.trim() ||
    !name(row.workflow_name) || !isInt(row.revision) || row.revision<1 || row.revision>1_000_001 ||
    typeof row.timezone!=='string' || typeof row.status!=='string' || !Object.hasOwn(statusLabel,row.status) ||
    !isArrayOf(row.steps,isStep))return false;
  try { new Intl.DateTimeFormat('en',{timeZone:row.timezone}); } catch { return false; }
  if(row.status==='held')return typeof row.hold==='string' && Object.hasOwn(holdText,row.hold) && row.steps.length===0;
  // Every step of the approved plan is on record, so the numbers run from 0 without a gap.
  const steps=new Set(row.steps.map(s=>s.step_index));
  return row.hold===null && row.steps.length>=2 && steps.size===row.steps.length && Math.max(...steps)===steps.size-1 &&
    row.steps.every((s,i,all)=>!i || Date.parse(s.run_at)>Date.parse(all[i-1]!.run_at));
}

export function historyPage(before:string|null,review:boolean):Guard<Page> {
  return (v):v is Page=>{
    if(!isObject(v) || !isArrayOf(v.items,isEntry) || v.items.length>25)return false;
    let previous=before;
    for(const row of v.items){
      if((previous && BigInt(row.id)>=BigInt(previous)) || (review && !needsReview(row)))return false;
      previous=row.id;
    }
    return v.next_before===null || (v.items.length>0 && v.next_before===previous);
  };
}
