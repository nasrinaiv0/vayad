import {ApiError, isInt, isObject, privateJson, type Guard} from '../../lib/api';
import {addDays} from '../../lib/draft';
import {assertPersonalSession, isUuid} from '../../lib/personalRecords';
import {isDraftCurrency} from '../../lib/markets';
import type {components} from '../../schema';
import {workspace} from '../../utils/supabase/client';
import {isCollectionRule} from './ruleValidation';
import {isDigest,isForecast,type Forecast} from './forecast';

type Schema = components['schemas'];
export type Rule = Schema['RuleDefinition-Input'];
export type Scope = Schema['GroupSelection'];
export type Workflow = Schema['GroupWorkflow'];
export type Approval = Schema['GroupApproval'];
export type Command = Schema['GroupCommand'];
export type Summary = Schema['GroupSummary'];
export type Overview = Schema['GroupOverview'];
export type Candidate = Schema['EligibleInvoice'];
export type TimedMatch = Candidate & {forecast:Schema['MatchForecast'] & Forecast};
export type Checkpoint = Schema['CollectionActivity'];
export type Choice = {id: string; name: string};
export type Membership = Choice & {manage:boolean; owner:string};
/** Whose clients and folders to read: a business, or with no ID the person's own account. */
export type Place = Pick<Membership,'manage'|'owner'> & {id:string|null};
export const collectionPath = '/api/v1/automation/group-collection';
export const workflows = collectionPath + '/workflows';
export const emptyScope: Scope = {all_folders:false, all_clients:false};
export const completeScope = (scope:Scope) => (scope.all_folders || !!scope.folder_ids?.length) &&
  (scope.all_clients || !!scope.client_ids?.length || !!scope.client_group_ids?.length);

const page = (v:unknown, item:(r:unknown) => boolean) => isObject(v) && Array.isArray(v.items) &&
  v.items.length <= 25 && v.items.every(item) && (v.next_after === null || (isUuid(v.next_after) && v.items.length > 0));
const isDate=(v:unknown):v is string=>typeof v==='string' && /^\d{4}-\d\d-\d\d$/.test(v) &&
  Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0,10)===v;

/** How long before the due date an invoice joins the plan: three days, or as early as its first step. */
export const leadDays=(rule:Rule)=>Math.max(3,...rule.steps.map(s=>-s.schedule.offset_days));

export function candidatePage(rule:Rule,scope:Scope,asOf:string):Guard<Schema['CollectionScopePage']> {
  const due=addDays(asOf,leadDays(rule));
  return (v):v is Schema['CollectionScopePage']=>page(v,row=>{
    if(!isObject(row) || !isUuid(row.invoice_id) || !isUuid(row.client_id) || typeof row.invoice_number!=='string' ||
      !isDate(row.due_date) || typeof row.currency!=='string' || !isDraftCurrency(row.currency) ||
      !isInt(row.outstanding_minor) || row.outstanding_minor<=0)return false;
    // An older service can return a balance, but it must never light a route.
    const detail=row.forecast;
    if(detail===undefined)return true;
    if(!isObject(detail) || typeof detail.reply_observed!=='boolean' || row.due_date!==due ||
      (!scope.all_clients && !scope.client_group_ids?.length && !scope.client_ids?.includes(row.client_id)))return false;
    if(!isDate(detail.issue_date) || detail.issue_date>row.due_date ||
      (detail.payment_status!=='partially_paid' && detail.payment_status!=='unpaid'))return false;
    if(detail.discovery_hold!=null)return (detail.discovery_hold==='missed_date' || detail.discovery_hold==='invalid_schedule' ||
      detail.discovery_hold==='missing_facts') &&
      isDigest(detail.digest) && Array.isArray(detail.occurrences) && detail.occurrences.length===0 &&
      Array.isArray(detail.simulation) && detail.simulation.length===0;
    const path=detail.reply_observed?'review':'outstanding';
    return isForecast(detail,rule) && detail.simulation[0]?.path===path;
  });
}

export function matchLabel({forecast}:TimedMatch) {
  if(forecast.discovery_hold)return 'Needs review';
  if(forecast.reply_observed)return 'Reply recorded';
  return forecast.payment_status==='partially_paid'?'Partly paid':'Unpaid';
}
export const isCheckpoints: Guard<Schema['CollectionProfilePage']> = (v):v is Schema['CollectionProfilePage'] =>
  isObject(v) && Array.isArray(v.items) && v.items.length <= 25 &&
  (v.next_before === null || (typeof v.next_before === 'string' && /^[1-9]\d{0,18}$/.test(v.next_before) && v.items.length > 0)) &&
  v.items.every(r => isObject(r) && typeof r.id === 'string' && typeof r.observed_at === 'string' && isObject(r.data) &&
    (r.data.days_overdue_checkpoint === 7 || r.data.days_overdue_checkpoint === 30) && typeof r.data.invoice_number === 'string' &&
    typeof r.data.due_date === 'string' && typeof r.data.currency === 'string' && isDraftCurrency(r.data.currency) &&
    isInt(r.data.original_minor) && isInt(r.data.outstanding_minor) && typeof r.data.prior_delivery_confirmed === 'boolean');

export const isState = (v:unknown):v is Schema['GroupState'] => isObject(v) && isUuid(v.id) && isInt(v.revision) &&
  v.revision > 0 && v.revision<=1_000_001 && (v.status==='draft' ? v.active_revision===null :
    (v.status==='active'||v.status==='paused'||v.status==='stopped') &&
    isInt(v.active_revision) && v.active_revision>0 && v.active_revision<=v.revision);

const transitions={activate:'active',resume:'active',pause:'paused',stop:'stopped'} as const;
export function confirmsCommand(current:Workflow,command:Command):Guard<Schema['GroupState']> {
  return (value):value is Schema['GroupState']=>isState(value) && value.id===current.id &&
    value.revision===command.expected_revision && value.status===transitions[command.action] &&
    value.active_revision===(command.action==='activate'?command.expected_revision:command.expected_active_revision);
}
export const isList: Guard<Schema['GroupWorkflowPage']> = (v):v is Schema['GroupWorkflowPage'] =>
  page(v, row => isObject(row) && typeof row.name === 'string' && isState(row));
const validIds=(ids:unknown):ids is string[]|undefined=>ids===undefined ||
  (Array.isArray(ids) && ids.length<=100 && ids.every(isUuid) && new Set(ids).size===ids.length);
const hasDefinition = (v:unknown):v is Pick<Workflow,'scope'|'connection_id'|'rule'> => isObject(v) &&
  (v.connection_id === null || isUuid(v.connection_id)) && isCollectionRule(v.rule) && isObject(v.scope) &&
  typeof v.scope.all_clients === 'boolean' && typeof v.scope.all_folders === 'boolean' &&
  validIds(v.scope.folder_ids) && validIds(v.scope.client_ids) && validIds(v.scope.client_group_ids) &&
  v.scope.all_folders!==!!v.scope.folder_ids?.length &&
  v.scope.all_clients!==!!(v.scope.client_ids?.length||v.scope.client_group_ids?.length);
export const isWorkflow = (v:unknown):v is Workflow => isObject(v) && typeof v.name==='string' &&
  hasDefinition(v) && isState(v);

// The latest save and the immutable approval may be different. Never let
// the definition from a different approval stand in for the one reviewed.
export function isApproval(v:unknown):v is Approval {
  if(!isObject(v) || !isState(v) || v.active_revision===null || !('approval' in v))return false;
  const a=v.approval;
  return isObject(a) && a.revision===v.active_revision && isUuid(a.connection_id) &&
    typeof a.approved_at==='string' && /(?:Z|[+-]\d\d:\d\d)$/.test(a.approved_at) &&
    Number.isFinite(Date.parse(a.approved_at)) && hasDefinition(a);
}

export const missingScope=(options:Options,scope:Scope,sender:string|null)=>
  missingChoices(options.clients,scope.client_ids).length>0 ||
  missingChoices(options.folders,scope.folder_ids).length>0 ||
  missingChoices(options.groups,scope.client_group_ids).length>0 ||
  (!!sender && !options.connections.some(row=>row.id===sender));
export const metrics: Record<keyof Overview,string> = {
  active_workflows:'Active', paused_workflows:'Paused', upcoming_jobs:'Upcoming', due_jobs:'Due', running_jobs:'Running',
  awaiting_payment:'Awaiting payment', completed_collections:'Completed', failed_jobs:'Failed', dead_letter_jobs:'Retries exhausted',
  unknown_jobs:'Unknown outcome', review_required_jobs:'Needs review', discovery_holds:'Discovery on hold',
};
export const isOverview = (v:unknown):v is Overview => isObject(v) && Object.keys(metrics).every(k => isInt(v[k]) && v[k] >= 0);

export async function groupRequest<T>(member:Membership, url:string, guard:Guard<T>, signal:AbortSignal,
  method:'GET'|'POST'|'PUT'='GET', body?:unknown): Promise<T> {
  if (!isUuid(member.id) || !url.startsWith('/api/v1/automation/')) throw new ApiError('Invalid workspace',403);
  const token = await assertPersonalSession(member.owner, signal);
  const response = await privateJson(url,token,method,guard,signal,body,member.id);
  await assertPersonalSession(member.owner,signal);
  return response;
}

export async function memberships(owner:string, signal:AbortSignal):Promise<Membership[]> {
  if (!workspace) throw new ApiError('Unavailable',503);
  const token=await assertPersonalSession(owner,signal);
  const {data,error} = await workspace.from('workspaces').select('id,name,workspace_members!inner(role)')
    .eq('workspace_members.user_id',owner).setHeader('Authorization','Bearer '+token).order('name').abortSignal(signal);
  await assertPersonalSession(owner,signal);
  if (error || !data) throw new ApiError('Unavailable',503);
  return data.flatMap(row => {
    const role = row.workspace_members[0]?.role;
    if (!isUuid(row.id) || typeof row.name !== 'string' || !['owner','admin','viewer','member'].includes(role)) return [];
    return [{id:row.id, name:row.name, owner, manage:role === 'owner' || role === 'admin'}];
  });
}

const choiceTables={
  folders:'invoice_folders',groups:'collection_client_groups',clients:'workspace_clients',connections:'email_connections',
} as const;
export type ChoiceKind = keyof typeof choiceTables;
type Page = {items:Choice[];next:number|null};
export type Options = Record<ChoiceKind,Choice[]> & {next:Partial<Record<ChoiceKind,number>>;waiting?:true};
export const emptyOptions:Options = {folders:[],groups:[],clients:[],connections:[],next:{}};
/** Nothing is known yet, which is not the same as nothing being there. */
export const waitingOptions:Options = {...emptyOptions,waiting:true};
export const missingChoices = (choices:Choice[], ids:string[]=[]) =>
  ids.filter(id=>!choices.some(choice=>choice.id===id));

// Only use the editor list to identify ambiguous names. The review sheet
// must never fill in a missing recipient from a previous lookup.
export function clientLabels(rows:Choice[],known:Choice[]=[]):Choice[] {
  const key=(row:Choice)=>row.name.normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase();
  const counts=new Map<string,number>();
  const suffixes=new Set<string>();
  const collisions=new Set<string>();
  for(const row of mergeChoices(known,rows)){
    const name=key(row);
    counts.set(name,(counts.get(name)??0)+1);
    const tag=name+' · '+row.id.slice(-8);
    if(suffixes.has(tag))collisions.add(tag);
    suffixes.add(tag);
  }
  return rows.map(row=>{
    const name=key(row);
    if(counts.get(name)===1)return row;
    const tag=row.id.slice(-8);
    return {...row,name:row.name+' · '+(collisions.has(name+' · '+tag)?row.id:tag)};
  });
}

const pageSize=100;
// One stable ordering for the editor, activity and approval sheets. A name
// is never a cursor or part of the request. Exact lookups use the same scope.
async function readChoices(member:Place,token:string,kind:ChoiceKind,signal:AbortSignal,
  selection:number|string[]):Promise<Page> {
  if (!workspace) throw new ApiError('Unavailable',503);
  const mail=kind==='connections';
  if(mail && !member.manage)throw new ApiError('Unavailable',403);
  // Folders, groups and shared senders belong to a business. A person's own account has clients only.
  if(member.id===null && kind!=='clients')return {items:[],next:null};
  const query=workspace.from(choiceTables[kind]).select(mail?'id,name:sender':'id,name').setHeader('Authorization','Bearer '+token);
  if(member.id===null)query.is('workspace_id',null);
  else query.eq('workspace_id',member.id);
  if(mail)query.eq('provider','fake').eq('status','connected');
  if(typeof selection==='number')query.range(selection,selection+pageSize);
  else query.in('id',selection);
  const {data,error}=await query.order(mail?'sender':'name').order('id').abortSignal(signal);
  if(error||!data)throw new ApiError('Unavailable',503);
  const items=data.slice(0,pageSize).flatMap((r:unknown)=>
    isObject(r) && isUuid(r.id) && typeof r.name==='string' && r.name.trim() &&
    (typeof selection==='number'||selection.includes(r.id))?[{id:r.id,name:r.name}]:[]);
  return {items,next:typeof selection==='number' && data.length>pageSize?selection+pageSize:null};
}

export async function choicePage(member:Place,kind:ChoiceKind,offset:number,signal:AbortSignal) {
  const token=await assertPersonalSession(member.owner,signal);
  const page=await readChoices(member,token,kind,signal,offset);
  await assertPersonalSession(member.owner,signal);
  return page;
}

// Later pages can overlap when a name changes or a selected ID was fetched
// separately. Keep the original order and at most one entry for each ID.
export function mergeChoices(previous:Choice[],items:Choice[]) {
  const byId=new Map(previous.map(item=>[item.id,item]));
  for(const item of items)byId.set(item.id,item);
  return [...byId.values()];
}

export function appendChoices(options:Options,kind:ChoiceKind,page:Page):Options {
  const next={...options.next};
  if(page.next===null)delete next[kind];
  else next[kind]=page.next;
  return {...options,[kind]:mergeChoices(options[kind],page.items),next};
}

export async function loadOptions(member:Place,signal:AbortSignal,sandbox:boolean,selected:Scope,
  sender:string|null,mode:'editor'|'selected'='editor'):Promise<Options> {
  const token=await assertPersonalSession(member.owner,signal);
  const next:Options['next']={};
  const read=async (kind:ChoiceKind,ids:string[]=[])=>{
    let rows:Choice[]=[];
    if(mode==='editor'){
      const page=await readChoices(member,token,kind,signal,0);
      rows=page.items;
      if(page.next!==null)next[kind]=page.next;
    }
    const missing=missingChoices(rows,ids);
    for(let n=0;n<missing.length;n+=25){
      const page=await readChoices(member,token,kind,signal,missing.slice(n,n+25));
      rows=mergeChoices(rows,page.items);
    }
    return rows;
  };
  const [folders,groups,clients,connections]=await Promise.all([
    read('folders',selected.folder_ids),read('groups',selected.client_group_ids),read('clients',selected.client_ids),
    sandbox && member.manage?read('connections',sender?[sender]:[]):[],
  ]);
  await assertPersonalSession(member.owner,signal);
  return {folders,groups,clients,connections,next};
}

export function message(error:unknown):string {
  if (error instanceof ApiError) {
    switch(error.status) {
      case 401: return 'Your session expired. Sign in again to continue.';
      case 403: return 'This workspace or action is unavailable. Check your role and workspace clearance.';
      case 404: return 'This workflow is no longer available.';
      case 409: return 'Another change was saved. Your edits are still here. Review the latest version before saving.';
      // The service names the step and says what to change.
      case 422: return /^(Step \d+ |Keep a check |Leave at least )/.test(error.message)?error.message:
        'Check the schedule, time zone and selected clients and folders.';
      case 503: return 'Collection storage is unavailable. Try again later.';
    }
  }
  return 'Could not verify the result. Check your connection and try again.';
}
