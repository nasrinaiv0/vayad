/* The owner console's data boundary. The database decides who the owner is and what may change:
   nothing here grants access, and every reply is checked before it is shown. */
import {hasFields, isArrayOf, isInt, isObject, isString, nullable} from '../../lib/api';
import {assertPersonalSession, isUuid} from '../../lib/personalRecords';
import {workspace} from '../../utils/supabase/client';

export type Access = 'none' | 'verify' | 'open';
export type AiFeature = 'designs' | 'help' | 'backgrounds';
export type Term = 'month' | 'year' | 'end';
export type Step = 'in_review' | 'completed' | 'closed';

export interface Account {id: string; email: string | null; joined: string | null; last_seen: string | null; until: string | null; owner: boolean}
export interface PrivacyRequest {
  id: string; kind: keyof typeof REQUEST_KINDS; status: keyof typeof REQUEST_STATUS; received: string; changed: string; email: string | null; open: boolean;
}
export interface AiState {designs: boolean; help: boolean; backgrounds: boolean; daily_limit: number | null; used: number}
export interface HistoryEntry {id: number; at: string; action: string; detail: string; email: string | null}
export interface ConsoleData {
  accounts: {total: number; rows: Account[]}; requests: PrivacyRequest[]; ai: AiState; history: HistoryEntry[];
}

export const REQUEST_KINDS = {access: 'Copy of their data', rectification: 'Correction', erasure: 'Erase or block data', account_deletion: 'Delete account'} as const;
export const REQUEST_STATUS = {received: 'New', in_review: 'In review', completed: 'Completed', closed: 'Closed', cancelled: 'Cancelled'} as const;
export const AI_NAMES: Record<AiFeature, string> = {designs: 'AI template designs', help: 'Aries help', backgrounds: 'AI page backgrounds'};

const isBool = (value: unknown) => typeof value === 'boolean';
const isWhen = (value: unknown) => typeof value === 'string' && Number.isFinite(Date.parse(value));
const keyOf = (names: object) => (value: unknown) => typeof value === 'string' && Object.hasOwn(names, value);

const isAccount = (v: unknown): v is Account => hasFields(v, {
  id: isUuid, email: nullable(isString), joined: nullable(isWhen), last_seen: nullable(isWhen), until: nullable(isWhen), owner: isBool});
const isRequest = (v: unknown): v is PrivacyRequest => hasFields(v, {
  id: isUuid, kind: keyOf(REQUEST_KINDS), status: keyOf(REQUEST_STATUS), received: isWhen, changed: isWhen, email: nullable(isString), open: isBool});
const isAi = (v: unknown): v is AiState => hasFields(v, {
  designs: isBool, help: isBool, backgrounds: isBool, daily_limit: nullable(isInt), used: isInt});
const isEntry = (v: unknown): v is HistoryEntry => hasFields(v, {
  id: isInt, at: isWhen, action: isString, detail: isString, email: nullable(isString)});
const isConsoleData = (v: unknown): v is ConsoleData => isObject(v) && isObject(v.accounts) && isInt(v.accounts.total) &&
  isArrayOf(v.accounts.rows, isAccount) && isArrayOf(v.requests, isRequest) && isAi(v.ai) && isArrayOf(v.history, isEntry);

export class ConsoleError extends Error {
  constructor(message: string, readonly kind: 'refused' | 'stale' | 'failed') {
    super(message);
    this.name = 'ConsoleError';
  }
}

async function call(owner: string, name: string, args: Record<string, unknown>, signal: AbortSignal): Promise<unknown> {
  if (!workspace) throw new ConsoleError('Account services are unavailable in this build.', 'failed');
  const token = await assertPersonalSession(owner, signal);
  const reply: {data: unknown; error: {code?: string} | null} = await workspace.rpc(name, args)
    .setHeader('Authorization', 'Bearer ' + token).abortSignal(signal);
  signal.throwIfAborted();
  if (reply.error) {
    const {code} = reply.error;
    if (code === '42501') throw new ConsoleError('Sign in again to use the console.', 'refused');
    if (code === '40001') throw new ConsoleError('This changed since the page loaded. Check it, then try again.', 'stale');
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
  const value = await call(owner, 'console_read', {p_search: search}, signal);
  if (isConsoleData(value)) return value;
  throw new ConsoleError('Unexpected reply', 'failed');
}

export type Change =
  | {type: 'access'; account: Account; term: Term}
  | {type: 'ai'; feature: AiFeature; on: boolean}
  | {type: 'limit'; limit: number}
  | {type: 'request'; request: PrivacyRequest; to: Step};

export async function applyChange(owner: string, change: Change): Promise<void> {
  const {signal} = new AbortController();
  switch (change.type) {
    case 'access': await call(owner, 'console_set_access', {p_account: change.account.id, p_term: change.term, p_seen: change.account.until}, signal); return;
    case 'ai': await call(owner, 'console_set_ai', {p_feature: change.feature, p_on: change.on}, signal); return;
    case 'limit': await call(owner, 'console_set_ai_limit', {p_limit: change.limit}, signal); return;
    case 'request': await call(owner, 'console_move_request', {p_request: change.request.id, p_from: change.request.status, p_to: change.to}, signal); return;
  }
}

/** True only for an owner signed in with two-factor. Other accounts never make this request. */
export async function consoleEntry(owner: string, signal: AbortSignal): Promise<boolean> {
  const level = await workspace?.auth.mfa.getAuthenticatorAssuranceLevel();
  if (signal.aborted || level?.data?.currentLevel !== 'aal2') return false;
  return await readAccess(owner, signal) === 'open';
}

export const hasAccess = (account: Account, now = Date.now()): boolean => account.until !== null && Date.parse(account.until) > now;
