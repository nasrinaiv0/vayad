import {isArrayOf, isInt, isObject} from '../../lib/api';
import type {components} from '../../schema';
import {ACTIONS, type RuleInput} from './ruleModel';

type Simulated = components['schemas']['SimulatedStep'];
export type Forecast = components['schemas']['SchedulePreview'] & {simulation:Simulated[]};

function agreesWithRule(row:Simulated,step:RuleInput['steps'][number],previous:Simulated|undefined) {
  // A missed step never ran. Only a stop that executed can close the later steps.
  if(previous?.branch==='stopped' || (previous?.action==='stop' && !previous.blocked_by_safety))
    return row.branch==='stopped' && row.action==='stop' && row.profile_checkpoint===null &&
      row.blocked_by_safety==='workflow stopped earlier';
  if(row.branch==='stopped' || row.blocked_by_safety==='workflow stopped earlier')return false;
  if(row.blocked_by_safety && row.blocked_by_safety!=='missed run' && !row.action.startsWith('send_'))return false;
  if(row.branch==='else')return row.action===(step.otherwise??'record_activity');
  const match=/^else-if-([1-5])$/.exec(row.branch);
  const index=row.branch==='if'?0:match?Number(match[1]):-1;
  return step.clauses?.[index]?.then===row.action;
}

export function isDigest(value:unknown):value is string {
  return typeof value==='string' && /^[a-f0-9]{64}$/.test(value);
}

export function isForecast(value:unknown,rule:RuleInput):value is Forecast {
  if(!isObject(value) || !isDigest(value.digest))return false;
  const {occurrences,simulation}=value;
  if(!isArrayOf(occurrences,(o):o is Forecast['occurrences'][number]=>isObject(o) &&
    isInt(o.step_index) && typeof o.step_name==='string' && typeof o.note==='string' &&
    typeof o.local==='string' && typeof o.utc==='string' && /(?:Z|\+00:00)$/.test(o.utc) &&
    Date.parse(o.local)===Date.parse(o.utc)) || !isArrayOf(simulation,(s):s is Simulated=>isObject(s) &&
    typeof s.step==='string' && ACTIONS.some(a=>a.value===s.action) && typeof s.branch==='string' &&
    (s.path==='outstanding'||s.path==='paid'||s.path==='review') &&
    (s.profile_checkpoint===null||s.profile_checkpoint===7||s.profile_checkpoint===30) &&
    (s.blocked_by_safety===null || typeof s.blocked_by_safety==='string' && s.blocked_by_safety.length>0)))return false;
  return occurrences.length===rule.steps.length && simulation.length===occurrences.length &&
    new Set(occurrences.map(o=>o.step_index)).size===occurrences.length &&
    occurrences.every((o,i)=>{
      const step=rule.steps[o.step_index],row=simulation[i]!;
      return step?.name===o.step_name && row.step_index===o.step_index && row.step===o.step_name &&
        agreesWithRule(row,step,simulation[i-1]) &&
        (i===0 || Date.parse(o.utc)>Date.parse(occurrences[i-1]!.utc)) &&
        (row.profile_checkpoint===null || row.profile_checkpoint===step.profile_checkpoint) &&
        row.path===simulation[0]!.path && (row.path==='outstanding' || !row.action.startsWith('send_') || !!row.blocked_by_safety);
    });
}
