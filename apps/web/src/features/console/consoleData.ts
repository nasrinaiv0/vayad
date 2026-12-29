/* The owner console's data boundary. The database decides who the owner is and what may change:
   nothing here grants access, and every reply is checked before it is shown. */
import {hasFields, isArrayOf, isInt, isObject, isString, nullable} from '../../lib/api';
import {assertPersonalSession, isUuid} from '../../lib/personalRecords';
import {workspace} from '../../utils/supabase/client';

export type Access = 'none' | 'verify' | 'open';
export type AiFeature = 'designs' | 'help' | 'backgrounds';
export type Term = 'month' | 'year' | 'end';
export type Step = 'in_review' | 'completed' | 'closed';

export const platforms = {web:'Web',android:'Android',ios:'iPhone',ipados:'iPad',macos:'Mac'};
export const kinds = {info:'Announcement',maintenance:'Maintenance',update:'Update',off:'Off'};
export interface Release {
  platform:keyof typeof platforms; kind:keyof typeof kinds; message:string;
  version:string|null; revision:number; changed:string|null;
}

export interface Account {source?:'owner'|'none'|'external'; plan?:'monthly'|'annual'|null; started?:string|null; ended?:string|null; id: string; email: string | null; joined: string | null; last_seen: string | null; until: string | null; owner: boolean}
export type HoldReason = keyof typeof HOLD_REASONS;
export interface PrivacyRequest {
  id: string; kind: keyof typeof REQUEST_KINDS; status: keyof typeof REQUEST_STATUS; received: string; changed: string; email: string | null; open: boolean;
  due_on: string; hold_reason: HoldReason | null; hold_until: string | null; told_at: string | null;
  /** The address of a deleted account, until the person is told. */
  notify: string | null;
}
export interface AiState {designs: boolean; help: boolean; backgrounds: boolean; used: number}
export interface HistoryEntry {id: number; at: string; action: string; detail: string; email: string | null}
export interface ConsoleData {
  releases?: Release[]; accounts: {premium?: number; expiring?: number; total: number; rows: Account[]}; requests: PrivacyRequest[]; ai: AiState; history: HistoryEntry[];
}

export const REQUEST_KINDS = {access: 'Copy of their data', rectification: 'Correction', erasure: 'Erase or block data', account_deletion: 'Delete account'} as const;
export const REQUEST_STATUS = {received: 'New', in_review: 'In review', completed: 'Completed', closed: 'Closed', cancelled: 'Canceled'} as const;
export const HOLD_REASONS = {identity: 'Checking who they are', handover: 'A business needs another owner', dispute: 'An open dispute',
  legal_duty: 'A legal duty', security: 'A security check'} as const;
export const AI_NAMES: Record<AiFeature, string> = {designs: 'AI template designs', help: 'Aries help', backgrounds: 'AI page backgrounds'};

const isBool = (value: unknown) => typeof value === 'boolean';
export const isWhen = (value: unknown) => typeof value === 'string' && Number.isFinite(Date.parse(value));
export const keyOf = (names: object) => (value: unknown) => typeof value === 'string' && Object.hasOwn(names, value);

const isRelease = (v:unknown):v is Release => hasFields(v,{
  platform:keyOf(platforms),kind:keyOf(kinds),message:isString,version:nullable(isString),revision:isInt,changed:nullable(isWhen),
});
const optional = (check:(v:unknown)=>boolean) => (v:unknown) => v===undefined || check(v);
const isAccount = (v: unknown): v is Account => hasFields(v, {
  source:optional(keyOf({owner:1,none:1,external:1})), plan:optional(nullable(keyOf({monthly:1,annual:1}))),
  started:optional(nullable(isWhen)), ended:optional(nullable(isWhen)),
  id: isUuid, email: nullable(isString), joined: nullable(isWhen), last_seen: nullable(isWhen), until: nullable(isWhen), owner: isBool});
const isRequest = (v: unknown): v is PrivacyRequest => hasFields(v, {
  id: isUuid, kind: keyOf(REQUEST_KINDS), status: keyOf(REQUEST_STATUS), received: isWhen, changed: isWhen, email: nullable(isString), open: isBool,
  due_on: isWhen, hold_reason: nullable(keyOf(HOLD_REASONS)), hold_until: nullable(isWhen), told_at: nullable(isWhen), notify: nullable(isString)});
const isAi = (v: unknown): v is AiState => hasFields(v, {
  designs: isBool, help: isBool, backgrounds: isBool, used: isInt});
const isEntry = (v: unknown): v is HistoryEntry => hasFields(v, {
  id: isInt, at: isWhen, action: isString, detail: isString, email: nullable(isString)});
const isConsoleData = (v: unknown): v is Omit<ConsoleData, 'requests'> => isObject(v) && isObject(v.accounts) && isInt(v.accounts.total) &&
  (v.releases===undefined || isArrayOf(v.releases,isRelease)) &&
  optional(isInt)(v.accounts.premium) && optional(isInt)(v.accounts.expiring) &&
  isArrayOf(v.accounts.rows, isAccount) && isAi(v.ai) && isArrayOf(v.history, isEntry);

export class ConsoleError extends Error {
  constructor(message: string, readonly kind: 'refused' | 'stale' | 'failed') {
    super(message);
    this.name = 'ConsoleError';
  }
}

export async function call(owner: string, name: string, args: Record<string, unknown>, signal: AbortSignal): Promise<unknown> {
  if (!workspace) throw new ConsoleError('Account services are unavailable in this build.', 'failed');
  const token = await assertPersonalSession(owner, signal);
  const reply: {data: unknown; error: {code?: string} | null} = await workspace.rpc(name, args)
    .setHeader('Authorization', 'Bearer ' + token).abortSignal(signal);
  signal.throwIfAborted();
  if (reply.error) {
    const {code} = reply.error;
    if (code === '42501') throw new ConsoleError('Sign in again to use the console.', 'refused');
    if (code === '40001') throw new ConsoleError('This changed since the page loaded. Check it, then try again.', 'stale');
    if (code === '23514' && name==='console_set_access') throw new ConsoleError('This subscription is managed outside Vayad.', 'stale');
    if (code === '23514') throw new ConsoleError('Not possible yet. The account still exists, or the request is on hold.', 'stale');
    throw new ConsoleError('The change wasn’t saved. Check your connection and try again.', 'failed');
  }
  return reply.data;
}

export async function readAccess(owner: string, signal: AbortSignal): Promise<Access> {
  const value = await call(owner, 'console_access', {}, signal);
  if (value === 'none' || value === 'verify' || value === 'open') return value;
  throw new ConsoleError('Unexpected reply', 'failed');
}

export async function readConsole(owner: string, search: string, signal: AbortSignal): Promise<ConsoleData> {
  const [value, requests] = await Promise.all([call(owner, 'console_read', {p_search: search}, signal), call(owner, 'console_requests', {}, signal)]);
  if (isConsoleData(value) && isArrayOf(requests, isRequest)) return {...value, requests};
  throw new ConsoleError('Unexpected reply', 'failed');
}

export type Change =
  | {type: 'publish'; notice: Release}
  | {type: 'access'; account: Account; term: Term}
  | {type: 'ai'; feature: AiFeature; on: boolean}
  | {type: 'request'; request: PrivacyRequest; to: Step}
  | {type: 'hold'; request: PrivacyRequest; reason: HoldReason; until: string}
  | {type: 'release'; request: PrivacyRequest}
  | {type: 'told'; request: PrivacyRequest};

// Older console replies did not distinguish complimentary and store-managed terms.
export function canChangeAccess(account: Account): boolean {
  if (account.source === 'none') return !account.plan && !account.started && !account.ended && !account.until;
  return account.source === 'owner' && !!account.plan && !!account.started && (!!account.until !== !!account.ended);
}

export async function applyChange(owner: string, change: Change): Promise<void> {
  const {signal} = new AbortController();
  switch (change.type) {
    case 'publish': {
      const {platform,kind,message,version,revision}=change.notice;
      await call(owner,'console_publish',{p_platform:platform,p_kind:kind,p_message:message,p_version:version,p_seen:revision},signal);
      return;
    }
    case 'access':
      if (!canChangeAccess(change.account)) throw new ConsoleError('Check the subscription source before changing access.', 'stale');
      await call(owner, 'console_set_access', {p_account: change.account.id, p_term: change.term, p_seen: change.account.until}, signal);
      return;
    case 'ai': await call(owner, 'console_set_ai', {p_feature: change.feature, p_on: change.on}, signal); return;
    case 'request': await call(owner, 'console_move_request', {p_request: change.request.id, p_from: change.request.status, p_to: change.to}, signal); return;
    case 'hold': await call(owner, 'console_hold_request', {p_request: change.request.id, p_reason: change.reason, p_until: change.until}, signal); return;
    case 'release': await call(owner, 'console_hold_request', {p_request: change.request.id, p_reason: null, p_until: null}, signal); return;
    case 'told': await call(owner, 'console_person_told', {p_request: change.request.id}, signal); return;
  }
}

/** True only for an owner signed in with two-factor. Other accounts never make this request. */
export async function consoleEntry(owner: string, signal: AbortSignal): Promise<boolean> {
  const level = await workspace?.auth.mfa.getAuthenticatorAssuranceLevel();
  if (signal.aborted || level?.data?.currentLevel !== 'aal2') return false;
  return await readAccess(owner, signal) === 'open';
}

/** Still to do: an open request, or a deleted account whose owner hasn't been told. */
export const isWaiting = (request: PrivacyRequest): boolean => request.open || request.notify !== null;

export const hasAccess = (account: Account, now = Date.now()): boolean => !account.ended && (!account.started || Date.parse(account.started)<=now) && account.until !== null && Date.parse(account.until) > now;
