import {isObject} from '../../lib/api';
import {formatMinor} from '../../lib/format';
import type {components} from '../../schema';

export type RuleInput = components['schemas']['RuleDefinition-Input'];
type Condition = NonNullable<RuleInput['steps'][number]['clauses']>[number]['when'];
export type Action = components['schemas']['SimulatedStep']['action'];
export type Anchor = components['schemas']['Schedule']['anchor'];
export type Step = RuleInput['steps'][number];
export type Clause = NonNullable<Step['clauses']>[number];
export type {Condition};
/** The service's own limits (services/api/automation.py). It rejects a longer rule. */
export const RULE_LIMITS = {steps:12, clauses:6, checks:96} as const;

export const ACTIONS: ReadonlyArray<{value: Action; label: string}> = [
  {value: 'send_invoice', label: 'Send the invoice'}, {value: 'send_reminder', label: 'Send a reminder'},
  {value: 'send_due_notice', label: 'Send a due notice'}, {value: 'send_final_notice', label: 'Send a final notice'},
  {value: 'notify_owner', label: 'Let me know'}, {value: 'request_review', label: 'Ask me to review'},
  {value: 'record_activity', label: 'Make a note'}, {value: 'stop', label: 'Stop here'},
];

const LARGE_BALANCE = 1_000_000;
/** What the built-in plan checks before a message: money is owed and nobody answered. */
export const OPEN: Condition = {all: [{fact: 'payment_status', any_of: ['unpaid', 'partially_paid']},
  {fact: 'reply_observed', equals: false}, {fact: 'disputed', equals: false},
  {fact: 'payment_pending', equals: false}, {fact: 'proof_pending', equals: false}]};
/** The answers that hold a reminder until a person has looked at them. */
export const ANSWERED: Condition = {any: [{fact: 'reply_observed', equals: true}, {fact: 'disputed', equals: true},
  {fact: 'payment_pending', equals: true}, {fact: 'proof_pending', equals: true}]};
export const PRESETS: ReadonlyArray<{id:string; label:string; condition:Condition}> = [
  {id: 'unpaid', label: 'Money is still owed', condition: {all: [{fact: 'payment_status', any_of: ['unpaid', 'partially_paid']}, {fact: 'recipient_valid', equals: true}]}},
  {id: 'disputed', label: 'A payment is disputed', condition: {fact: 'disputed', equals: true}},
  {id: 'partial', label: 'Part was paid', condition: {fact: 'payment_status', any_of: ['partially_paid']}},
  {id: 'overdue', label: 'The invoice is late', condition: {fact: 'overdue', equals: true}},
  {id: 'reply', label: 'The client replied', condition: {fact: 'reply_observed', equals: true}},
  {id: 'proof', label: 'Proof needs a check', condition: {fact: 'proof_pending', equals: true}},
  {id: 'extension', label: 'The client needs more time', condition: {fact: 'extension_requested', equals: true}},
  {id: 'open', label: 'Money is owed and nobody answered', condition: OPEN},
  {id: 'answered', label: 'The client answered or paid something to check', condition: ANSWERED},
  {id: 'large', label: 'Large balance', condition: {fact: 'outstanding_minor', op: 'gt', value: LARGE_BALANCE}},
];

function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (isObject(value)) return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
  return JSON.stringify(value);
}

// Keep the short description tied to the *whole* saved condition. If the
// checks change, describe each test in order instead of claiming the default.
export const sameCondition=(a:Condition,b:Condition)=>canonical(a)===canonical(b);
export function describeCondition(condition: Condition):string {
  const key=canonical(condition);
  if(key===canonical(OPEN))return 'Money is still owed, with no reply, dispute, pending payment or proof to check';
  const preset=PRESETS.find(p=>canonical(p.condition)===key);
  // Group approvals may cover more than one currency. Show the actual
  // comparison in ledger units, including when it coincides with a preset.
  if(preset?.id==='unpaid')return 'Unpaid or partly paid and the recipient is valid';
  if(preset && preset.id!=='large')return preset.label;
  if('all' in condition && Array.isArray(condition.all))return condition.all.map(describeCondition).join(' and ');
  if('any' in condition && Array.isArray(condition.any))return '('+condition.any.map(describeCondition).join(' or ')+')';
  if('not' in condition && isObject(condition.not))return 'Except when ('+describeCondition(condition.not)+')';
  if('fact' in condition && typeof condition.fact==='string'){
    const label=condition.fact.replaceAll('_',' ');
    if('any_of' in condition)return label+' is '+condition.any_of.join(' or ').replaceAll('_',' ');
    if('op' in condition){
      const operator={gt:'>',gte:'≥',lt:'<',lte:'≤',eq:'='}[condition.op];
      if(condition.fact==='outstanding_minor')return 'Outstanding balance '+operator+' '+condition.value+' minor units in each invoice currency';
      return label+' '+operator+' '+condition.value;
    }
    return label+(condition.equals===false?' is false':' is true');
  }
  return 'Custom condition';
}
export const ANCHORS: readonly Anchor[] = ['due_date', 'issue_date', 'approval'];
export const toAnchor = (v: string, fallback: Anchor): Anchor => ANCHORS.find(a => a === v) ?? fallback;
export const toAction = (v: string, fallback: Action): Action => ACTIONS.find(a => a.value === v)?.value ?? fallback;
export function presetFor(condition: Condition) {
  const preset = PRESETS.find(p => canonical(p.condition) === canonical(condition));
  if (!preset) throw new Error('Unsupported condition');
  return preset.id;
}

export interface ClauseModel { key: number; preset: (typeof PRESETS)[number]['id']; then: Action }
export interface StepModel { key: number; name: string; anchor: Anchor; offset: number; time: string; clauses: ClauseModel[]; otherwise: Action }


export function conditionFor(id:string) {
  const preset=PRESETS.find(p=>p.id===id);
  if(!preset) throw new Error('Unsupported condition');
  return preset;
}

// A short label can represent more than one check. Count the underlying
// facts using the same shape as the rule submitted to the service.
export function checkCount(condition:Condition):number {
  if('not' in condition)return checkCount(condition.not);
  if('fact' in condition)return 1;
  const children='all' in condition?condition.all:condition.any;
  return children.reduce((total,child)=>total+checkCount(child),0);
}

export function remainingChecks(rule:RuleInput) {
  return RULE_LIMITS.checks-rule.steps.flatMap(s=>s.clauses??[])
    .reduce((count,c)=>count+checkCount(c.when),0);
}

// The server resolves time zone, weekday and quiet hour adjustments. Exact
// duplicates can be explained immediately, beside the fields being edited.
export function sameTimeAs(steps:StepModel[],index:number) {
  const step=steps[index]!;
  return steps.findIndex((other,i)=>index!==i && other.anchor===step.anchor &&
    other.offset===step.offset && other.time===step.time);
}

export function nextReminderDay(steps:StepModel[]) {
  const days=steps.filter(s=>s.anchor==='due_date').map(s=>s.offset);
  const next=Math.max(0,...days)+7;
  if(next<=120)return next;
  // The last reminder is already near day 120. Find an unused week
  // instead of clamping every new step to the same date.
  let day=7;
  while(days.includes(day))day+=7;
  return day;
}

export function conditionLabel(id:string,currency:string) {
  return id==='large'?'More than '+formatMinor(currency,LARGE_BALANCE)+' is due':conditionFor(id).label;
}

export const labelFor = (value:Action) => ACTIONS.find(a=>a.value===value)!.label;

export function dayLabel(step:StepModel) {
  const count=Math.abs(step.offset);
  const date=step.anchor==='approval'?'approval':step.anchor==='due_date'?'the due date':'the issue date';
  return (count ? count+(count===1?' day ':' days ')+(step.offset<0?'before ':'after '):'On ')+date;
}

/** When a step runs, in the short words the map uses. */
export function whenLabel({anchor,offset_days:days}:Step['schedule']) {
  const size=Math.abs(days);
  const count=size+(size===1?' day':' days');
  if(anchor==='due_date')return days===0?'Due today':days<0?count+' before':count+' overdue';
  const date=anchor==='issue_date'?'issue':'approval';
  return days===0?'On '+(date==='issue'?'the issue date':'approval'):count+(days<0?' before ':' after ')+date;
}

/** The same date as a sentence, for sheets and approvals. */
export function dateLabel({anchor,offset_days:days}:Step['schedule']) {
  const size=Math.abs(days);
  const date=anchor==='approval'?'approval':anchor==='due_date'?'the due date':'the issue date';
  if(!days)return 'On '+date;
  const count=size+(size===1?' day ':' days ')+(days<0?'before':'after');
  return anchor==='due_date'?count:count+' '+date;
}

export function branchLabel(branch:string) {
  if(branch==='if')return 'Condition 1';
  if(branch==='else')return 'No match';
  const match=/^else-if-([1-5])$/.exec(branch);
  return match?'Condition '+(Number(match[1])+1):'Result';
}
