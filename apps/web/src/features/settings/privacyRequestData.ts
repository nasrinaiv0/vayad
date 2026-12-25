/* Requests about a person's own data. The database keeps the dates and decides what may change. */
import {hasFields, isArrayOf} from '../../lib/api';
import {assertPersonalSession} from '../../lib/personalRecords';
import {workspace} from '../../utils/supabase/client';

export const REQUEST_NAMES = {access: 'Access my data', rectification: 'Correct my data', erasure: 'Erase or block my data', account_deletion: 'Delete my account'} as const;
export const REQUEST_STATES = {received: 'Received', in_review: 'In review', completed: 'Done', closed: 'Closed', cancelled: 'Cancelled'} as const;
export type RequestKind = keyof typeof REQUEST_NAMES;
export interface PrivacyRequest {id: string; kind: RequestKind; status: keyof typeof REQUEST_STATES; created_at: string; due_on: string; on_hold: boolean}
export interface PrivacyRecord {available: boolean; requests: PrivacyRequest[]}

/** Where a person can always write, also when requests are closed in the app. */
export const PRIVACY_EMAIL = 'dpo@nasrinai.com';

const keyOf = (names: object) => (value: unknown) => typeof value === 'string' && Object.hasOwn(names, value);
const isDate = (value: unknown) => typeof value === 'string' && Number.isFinite(Date.parse(value));
const isRequest = (value: unknown): value is PrivacyRequest => hasFields(value, {
  id: v => typeof v === 'string', kind: keyOf(REQUEST_NAMES), status: keyOf(REQUEST_STATES), created_at: isDate, due_on: isDate, on_hold: v => typeof v === 'boolean'});

export const isOpen = ({status}: PrivacyRequest) => status === 'received' || status === 'in_review';

async function connect(owner: string, signal: AbortSignal) {
  if (!workspace) throw new Error('Account services are unavailable in this build.');
  return {client: workspace, authorization: 'Bearer ' + await assertPersonalSession(owner, signal)};
}

export async function readRequests(owner: string, signal: AbortSignal): Promise<PrivacyRecord> {
  const {client, authorization} = await connect(owner, signal);
  const [available, listed] = await Promise.all((['privacy_intake_available', 'read_privacy_requests'] as const)
    .map(name => client.rpc(name).setHeader('Authorization', authorization).abortSignal(signal)));
  await assertPersonalSession(owner, signal);
  const open: unknown = available?.data;
  const requests: unknown = listed?.data;
  if (available?.error || listed?.error || typeof open !== 'boolean' || !isArrayOf(requests, isRequest)) throw new Error('Unexpected reply');
  return {available: open, requests};
}

// Not signed in, not allowed, or closed in the meantime. Anything else can be a lost answer.
const REFUSED = new Set(['42501', 'PGRST301', 'PGRST302', 'PGRST303']);

/** Resolves with what the server said. A lost answer rejects: the request may or may not be there. */
export async function sendRequest(owner: string, kind: RequestKind): Promise<'sent' | 'already_open' | 'refused'> {
  const {client, authorization} = await connect(owner, new AbortController().signal);
  const {error} = await client.from('privacy_requests').insert({kind}).setHeader('Authorization', authorization);
  if (!error) return 'sent';
  if (error.code === '23505') return 'already_open';
  if (REFUSED.has(error.code)) return 'refused';
  throw new Error('No answer from the server');
}

/** True only when the server moved it to cancelled. That works until someone starts the review. */
export async function cancelRequest(owner: string, id: string): Promise<boolean> {
  const {client, authorization} = await connect(owner, new AbortController().signal);
  const {data, error} = await client.from('privacy_requests').update({status: 'cancelled'})
    .setHeader('Authorization', authorization).eq('id', id).eq('status', 'received').select('id').maybeSingle();
  if (error) throw new Error('No answer from the server');
  return data !== null;
}
