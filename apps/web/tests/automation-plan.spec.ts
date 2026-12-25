import {expect,test} from '@playwright/test';
import {bottom,elbow,fitZoom,layoutWires,mapColumns,shoulder,top,type Box} from '../src/features/automation/mapLayout';
import {answerAction,copyStep,hasBranches,insertStep,isQuietCheck,mainAction,messageCount,moveStep,planOf,removeStep,saveStep,sends,setAnswerAction,
  type Change,type Plan,type StepKind} from '../src/features/automation/planModel';
import {starterOf,startersFor} from '../src/features/automation/starters';
import {whenLabel,type RuleInput} from '../src/features/automation/ruleModel';
import {isCollectionRule} from '../src/features/automation/ruleValidation';
import {historyPage} from '../src/features/automation/historyModel';
import type {components} from '../src/schema';

type Preview=components['schemas']['SchedulePreview'];
const base='http://127.0.0.1:8765/api/v1/automation';
const unpaid={payment_status:'unpaid',outstanding_minor:2500000,overdue:false,days_past_due:0,connection_healthy:true,disputed:false,
  extension_requested:false,invoice_issued:true,payment_pending:false,proof_pending:false,recipient_valid:true,reply_observed:false,sends_so_far:0};
let template:RuleInput;
test.beforeAll(async({playwright})=>{
  const api=await playwright.request.newContext();
  const rule:unknown=await (await api.get(base+'/group-collection/template')).json();
  if(!isCollectionRule(rule))throw new Error('The plan the service starts with is not one the builder can open');
  template=rule;
});

const changed=(change:Change):Plan=>{ if('problem' in change)throw new Error(change.problem); return change.plan; };
const problem=(change:Change)=>'problem' in change?change.problem:'';
const days=(plan:Plan)=>plan.rule.steps.map(step=>step.schedule.offset_days);
const checks=(plan:Plan)=>plan.rule.steps.flatMap(step=>step.profile_checkpoint??[]);
/** What the service itself says about a plan. The page only shows plans this accepts as they are. */
async function service(api:import('@playwright/test').APIRequestContext,rule:RuleInput) {
  const response=await api.post(base+'/preview',{data:{rule,issue_date:'2027-01-04',due_date:'2027-02-01',approved_at:'2027-01-04T00:00:00Z',facts:unpaid}});
  expect(response.status(),await response.text()).toBe(200);
  const body:Preview=await response.json();
  return body.check!.problems.map(p=>p.message);
}

test('a new step lands exactly where its plus is, on a day that keeps the distance',async({request})=>{
  const plan=planOf(template);
  expect(days(plan)).toEqual([-3,0,7,30]);
  expect([0,1,2,3,4].map(place=>days(changed(insertStep(plan,place,'reminder'))))).toEqual([
    [-7,-3,0,7,30],[-3,-1,0,7,30],[-3,0,3,7,30],[-3,0,7,14,30],[-3,0,7,30,37]]);
  for(const kind of ['reminder','wait','condition','tell','review','stop'] satisfies StepKind[])
    for(const place of [0,1,2,3,4]){
      const change=insertStep(plan,place,kind);
      const next=changed(change);
      expect(next.rule.steps[place]?.name).toBeTruthy();
      expect('key' in change && next.keys.indexOf(change.key!)).toBe(place);
      expect(checks(next)).toEqual([7,30]);
      expect(await service(request,next.rule)).toEqual([]);
    }
});

test('the limits of the service are explained instead of broken',()=>{
  let plan=planOf(template);
  for(let n=0;n<8;n++)plan=changed(insertStep(plan,plan.keys.length,'wait'));
  expect(plan.keys).toHaveLength(12);
  expect(new Set(plan.keys).size).toBe(12);
  expect(problem(insertStep(plan,2,'wait'))).toContain('up to 12 steps');
  expect(problem(copyStep(plan,0))).toContain('up to 12 steps');
  const busy=changed(insertStep(planOf(template),1,'reminder'));
  expect(problem(insertStep(busy,1,'reminder'))).toContain('at most 3 messages in 7 days');
  const tight=changed(insertStep(busy,1,'wait'));
  expect(problem(insertStep(tight,1,'wait'))).toContain('no free day');
  let many=planOf(template);
  for(let n=0;n<6;n++)many=changed(insertStep(many,many.keys.length,'reminder'));
  expect(messageCount(many.rule)).toBe(10);
  expect(many.rule.policy?.max_sends).toBe(10);
  expect(problem(insertStep(many,many.keys.length,'reminder'))).toContain('up to 10 messages');
});

test('a message limit the owner chose is not raised behind their back',()=>{
  const capped=planOf({...template,policy:{...template.policy!,max_sends:2}});
  expect(changed(insertStep(capped,4,'reminder')).rule.policy?.max_sends).toBe(2);
  expect(changed(insertStep(planOf(template),4,'reminder')).rule.policy?.max_sends).toBe(5);
  expect(changed(insertStep(planOf(template),4,'tell')).rule.policy?.max_sends).toBe(4);
});

test('removing or moving the day 7 message leaves a check that sends nothing',async({request})=>{
  const plan=planOf(template);
  const removed=removeStep(plan,2);
  const quiet=changed(removed);
  expect(days(quiet)).toEqual([-3,0,7,30]);
  expect(quiet.keys).toEqual(plan.keys);
  expect(isQuietCheck(quiet.rule.steps[2]!)).toBe(true);
  expect('note' in removed && removed.note).toContain('day 7 check stays');
  expect(problem(removeStep(quiet,2))).toContain('has to stay');
  expect(problem(moveStep(quiet,2,1))).toContain('stays on its day');
  const step=plan.rule.steps[2]!;
  const later=changed(saveStep(plan,2,{...step,schedule:{...step.schedule,offset_days:10}}));
  expect(days(later)).toEqual([-3,0,7,10,30]);
  expect(isQuietCheck(later.rule.steps[2]!)).toBe(true);
  expect(sends(later.rule.steps[3]!)).toBe(true);
  // The reminder on day 0 can take the quiet day. The empty day then goes away.
  expect(days(changed(moveStep(quiet,1,1)))).toEqual([-3,7,30]);
  for(const next of [quiet,later]){expect(checks(next)).toEqual([7,30]);expect(await service(request,next.rule)).toEqual([]);}
});

test('move, copy and save keep each step recognisable while the dates stay in order',()=>{
  const plan=planOf(template);
  const moved=changed(moveStep(plan,0,1));
  expect(days(moved)).toEqual([-3,0,7,30]);
  expect(moved.keys).toEqual([2,1,3,4]);
  expect(moved.rule.steps[1]!.name).toBe(template.steps[0]!.name);
  expect(changed(moveStep(moved,1,-1)).rule).toEqual(plan.rule);
  expect(problem(moveStep(plan,0,-1))).toContain('first step');
  expect(problem(moveStep(plan,3,1))).toContain('last step');
  const copied=changed(copyStep(plan,3));
  expect(days(copied)).toEqual([-3,0,7,30,37]);
  expect(copied.rule.steps[4]!.name).toBe(template.steps[3]!.name+' (copy)');
  const first=plan.rule.steps[0]!;
  const later=changed(saveStep(plan,0,{...first,schedule:{...first.schedule,offset_days:14}}));
  expect(days(later)).toEqual([0,7,14,30]);
  expect(later.keys).toEqual([2,3,1,4]);
});

test('an answer from the client is one branch for the whole plan',async({request})=>{
  const plan=changed(setAnswerAction(planOf(template),'request_review'));
  expect(answerAction(plan.rule)).toBe('request_review');
  expect(plan.rule.steps.every(step=>step.clauses?.length===2 && !hasBranches(step,'request_review'))).toBe(true);
  expect(answerAction(changed(insertStep(plan,4,'reminder')).rule)).toBe('request_review');
  expect(changed(setAnswerAction(plan,undefined)).rule).toEqual(template);
  expect(await service(request,plan.rule)).toEqual([]);
  const branching=changed(insertStep(plan,2,'condition'));
  expect(branching.rule.steps.map(step=>hasBranches(step,'request_review'))).toEqual([false,false,true,false,false]);
  expect(mainAction(plan.rule.steps[0]!,'request_review')).toBe('send_invoice');
});

test('every ready-made flow is one the service accepts and the builder can reopen',async({request})=>{
  const starters=startersFor(template);
  expect(starters.map(s=>s.label)).toEqual(['Gentle','Standard','Firm','Deposit first']);
  expect(starters[1]!.rule).toEqual(template);
  for(const {rule,id} of starters){
    expect(isCollectionRule(rule)).toBe(true);
    expect(await service(request,rule)).toEqual([]);
    expect(starterOf({...rule,name:'Another name',timezone:'Europe/London'},starters)?.id).toBe(id);
    expect(rule.policy?.max_sends).toBe(messageCount(rule));
  }
  expect(starterOf(changed(insertStep(planOf(template),4,'tell')).rule,starters)).toBeUndefined();
});

test('the builder opens plans of any length but never one without its two checks',()=>{
  const [a,b,c,d]=template.steps;
  expect(isCollectionRule(template)).toBe(true);
  expect(isCollectionRule({...template,steps:[c,d]})).toBe(true);
  expect(isCollectionRule({...template,steps:[a,b,c]})).toBe(false);
  expect(isCollectionRule({...template,steps:[b,a,c,d]})).toBe(false);
  expect(isCollectionRule({...template,steps:[a,{...b!,channel:'whatsapp'},c,d]})).toBe(true);
  expect(isCollectionRule({...template,steps:[a,{...b,channel:'pigeon'},c,d]})).toBe(false);
  expect(isCollectionRule({...template,steps:[a,{...b,schedule:{...b!.schedule,anchor:'approval'}},c,d]})).toBe(false);
  const entry=(steps:number[])=>({next_before:null,items:[{id:'9',recorded_at:'2027-01-04T00:00:00Z',invoice_number:'INV-0044',workflow_name:'Plan',revision:1,
    timezone:'UTC',status:'active',hold:null,steps:steps.map((step_index,i)=>({step_index,name:'Step',state:'scheduled',run_at:`2027-02-${String(i+1).padStart(2,'0')}T09:00:00Z`,retry_at:null}))}]});
  const page=historyPage(null,false);
  expect(page(entry([0,1]))).toBe(true);
  expect(page(entry([0,1,2,3,4,5,6,7,8,9,10,11]))).toBe(true);
  expect(page(entry([0,1,3]))).toBe(false);
  expect(page(entry([0,1,2,3,4,5,6,7,8,9,10,11,12]))).toBe(false);
});

test('dates read the way people say them',()=>{
  const say=(offset_days:number,anchor:'due_date'|'issue_date'|'approval'='due_date')=>whenLabel({anchor,offset_days,local_time:'09:00'});
  expect([say(-3),say(-1),say(0),say(1),say(30)]).toEqual(['3 days before','1 day before','Due today','1 day overdue','30 days overdue']);
  expect([say(2,'issue_date'),say(0,'approval')]).toEqual(['2 days after issue','On approval']);
});

test('lines meet the middle of every box with rounded right angles',()=>{
  const box=(x:number,y:number,w=100,h=50):Box=>({x,y,w,h});
  expect(top(box(10,20))).toEqual({x:60,y:20});
  expect(bottom(box(10,20))).toEqual({x:60,y:70});
  expect(elbow({x:50,y:0},{x:50,y:40},20)).toBe('M50 0V40');
  expect(elbow({x:50,y:0},{x:150,y:40},20)).toBe('M50 0V13Q50 20 57 20H143Q150 20 150 27V40');
  expect(elbow({x:150,y:0},{x:50,y:40},20)).toBe('M150 0V13Q150 20 143 20H57Q50 20 50 27V40');
  // A short step sideways makes the turns smaller instead of letting them cross.
  expect(elbow({x:50,y:0},{x:56,y:40},20)).toBe('M50 0V17Q50 20 53 20H53Q56 20 56 23V40');
  expect(shoulder({x:0,y:20},{x:50,y:40})).toBe('M0 20H43Q50 20 50 27V40');
  expect(shoulder({x:200,y:20},{x:150,y:40})).toBe('M200 20H157Q150 20 150 27V40');
  const boxes=new Map([['a',box(0,0)],['b',box(120,0,100,70)],['c',box(60,110)],['d',box(0,220)],['e',box(120,220)],['plus',box(-30,190,20,20)]]);
  const wires=layoutWires([{id:'join',stage:1,from:['a','b'],to:['c']},{id:'fan',stage:2,from:['c'],to:['d','e']},{id:'gone',stage:9,from:['c'],to:['nowhere']}],
    [{id:'first',box:'d',side:'left',from:'plus'}],boxes);
  expect(wires.map(w=>w.id)).toEqual(['join-0','join-1','fan-0','fan-1','first']);
  // Boxes of different heights still turn on one shared line.
  expect(wires[0]!.d).toContain('50 90 57 90');
  expect(wires[1]!.d).toContain('170 90 163 90');
  const between=layoutWires([{id:'rows',stage:2,from:['a','b'],to:['d','e']}],[],boxes);
  expect(between.map(w=>[w.id,w.stage])).toEqual([['rows-in-0',2],['rows-in-1',2],['rows-out-0',3],['rows-out-1',3]]);
  expect(new Set(between.slice(0,2).map(w=>w.d.split('V').at(-1))).size).toBe(1);
});

test('a box one pixel beside its line still gets a straight line',()=>{
  // The page rounds the place of a box, so the middle card can seem to stand a pixel off.
  const card=(x:number,y:number):Box=>({x,y,w:100,h:50}),shift=(id:string,from:string[],to:string[])=>({id,stage:1,from,to});
  const boxes=new Map([['up',card(100,0)],['a',card(0,100)],['b',card(101,100)],['c',card(200,100)],['down',card(100,200)],['row',card(1,300)],['mid',card(99,300)],['far',card(200,300)]]);
  const drawn=(from:string[],to:string[])=>layoutWires([shift('x',from,to)],[],boxes).map(wire=>wire.d);
  expect(drawn(['up'],['a','b','c'])[1]).toBe('M150 50V100');
  expect(drawn(['a','b','c'],['down'])[1]).toBe('M150 150V200');
  expect(drawn(['a','b','c'],['row','mid','far']).filter(line=>/^M[0-9.]+ [0-9.]+V[0-9.]+$/.test(line))).toHaveLength(2);
});

test('the map grows with its widest row and still fits when asked',()=>{
  expect(mapColumns({dates:[0,0,0],people:3,after:[0]})).toBe(3);
  expect(mapColumns({dates:[0,3,0,0],people:3,after:[0]})).toBe(6);
  expect(mapColumns({dates:[0,0,0],people:4,after:[0,3]})).toBe(5);
  expect(fitZoom(320,340)).toBe(1);
  expect(fitZoom(680,340)).toBe(.5);
  expect(fitZoom(4000,340)).toBe(.4);
});
