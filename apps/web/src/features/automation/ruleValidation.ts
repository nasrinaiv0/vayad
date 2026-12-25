import {isInt, isObject} from '../../lib/api';
import type {components} from '../../schema';
import {CHANNELS} from './channels';
import {ACTIONS, ANCHORS, RULE_LIMITS, type RuleInput} from './ruleModel';

type Schema = components['schemas'];
const flags = ['overdue','disputed','extension_requested','payment_pending','proof_pending',
  'recipient_valid','connection_healthy','reply_observed','invoice_issued'] satisfies Schema['IsTrue']['fact'][];
const counts = ['outstanding_minor','sends_so_far','days_past_due'] satisfies Schema['Compare']['fact'][];
const comparisons = ['gt','gte','lt','lte','eq'] satisfies Schema['Compare']['op'][];
const statuses = ['unpaid','partially_paid','paid','overpaid'] satisfies Schema['StatusIs']['any_of'];
const action = (v:unknown) => ACTIONS.some(a=>a.value===v);
const anchor = (v:unknown) => ANCHORS.some(a=>a===v);
const inRange = (v:unknown,min:number,max:number) => isInt(v) && v>=min && v<=max;
const time = (v:unknown) => typeof v==='string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const name = (v:unknown) => typeof v==='string' && /^[^\x00-\x1f\x7f]{1,80}$/u.test(v);

function validPolicy(p:unknown) {
  if(!isObject(p) || !inRange(p.max_sends,1,10) || !inRange(p.min_spacing_hours,1,336) ||
    !inRange(p.missed_run_grace_hours,0,72) || typeof p.business_days_only!=='boolean' ||
    typeof p.acknowledge_payment!=='boolean' || typeof p.include_owner_email!=='boolean' ||
    typeof p.include_owner_phone!=='boolean' || typeof p.include_payment_link!=='boolean')return false;
  const quiet=p.quiet_hours;
  return quiet==null || (isObject(quiet) && time(quiet.start) && time(quiet.end) && quiet.start!==quiet.end);
}

// Reject ambiguous or truncated expressions before displaying or approving
// them. Bound recursion and total leaves to the service's rule contract.
function conditionGuard() {
  let leaves=0;
  function valid(v:unknown,depth=1):boolean {
    if(!isObject(v) || depth>4)return false;
    const size=Object.keys(v).length;
    if('not' in v)return size===1 && valid(v.not,depth+1);
    if('all' in v || 'any' in v){
      const children='all' in v?v.all:v.any;
      return size===1 && Array.isArray(children) && children.length>0 && children.length<=8 &&
        children.every(child=>valid(child,depth+1));
    }
    if(++leaves>RULE_LIMITS.checks)return false;
    if(v.fact==='payment_status')return size===2 && Array.isArray(v.any_of) &&
      v.any_of.length>0 && v.any_of.length<=4 && v.any_of.every(s=>statuses.includes(s));
    if(counts.some(f=>f===v.fact))return size===3 && comparisons.some(op=>op===v.op) && inRange(v.value,0,1e15);
    return size===2 && flags.some(f=>f===v.fact) && typeof v.equals==='boolean';
  }
  return valid;
}

function isDefinition(v:unknown):v is RuleInput {
  if(!isObject(v) || !name(v.name) || typeof v.timezone!=='string' || !validPolicy(v.policy) ||
    !Array.isArray(v.steps) || !v.steps.length || v.steps.length>RULE_LIMITS.steps)return false;
  try { new Intl.DateTimeFormat('en',{timeZone:v.timezone}); } catch { return false; }
  const valid=conditionGuard();
  return v.steps.every(s=>isObject(s) && name(s.name) && isObject(s.schedule) &&
    anchor(s.schedule.anchor) && inRange(s.schedule.offset_days,-60,120) &&
    time(s.schedule.local_time) && action(s.otherwise) &&
    (s.channel===undefined || CHANNELS.some(c=>c.value===s.channel)) &&
    (s.clauses===undefined || (Array.isArray(s.clauses) && s.clauses.length<=RULE_LIMITS.clauses &&
      s.clauses.every(c=>isObject(c) && action(c.then) && valid(c.when)))));
}

export const isCustomRule = (v:unknown):v is RuleInput =>
  isDefinition(v) && v.steps.every(s=>s.profile_checkpoint==null);

// The same shape the service asks of every Group Collection. How many steps there are, and when, is
// up to the owner. The client's page needs one check on day 7 and one on day 30.
export const isCollectionRule = (v:unknown):v is RuleInput =>
  isDefinition(v) && v.steps.every((s,i)=>s.schedule.anchor==='due_date' &&
    (s.profile_checkpoint==null || s.profile_checkpoint===s.schedule.offset_days) &&
    (!i || inOrder(v.steps[i-1]!.schedule,s.schedule))) &&
  [7,30].every(day=>v.steps.filter(s=>s.profile_checkpoint===day).length===1);

function inOrder(a:RuleInput['steps'][number]['schedule'],b:RuleInput['steps'][number]['schedule']) {
  return a.offset_days<b.offset_days || (a.offset_days===b.offset_days && a.local_time<=b.local_time);
}
