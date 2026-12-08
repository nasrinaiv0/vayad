import type {components} from '../../schema';
import {ApiError, getJson, isInt, isObject, postJson} from '../../lib/api';
import {addDays, blankDraft, blankLine, isCurrencyCode, isTotals, parseCarried, termsLabel, draftPayload,
  type CarriedContent, type Draft, type DraftParty, type DraftPresentation, type Totals} from '../../lib/draft';
import {workspace} from '../../utils/supabase/client';
import type {SavedDraft} from '../account/privateWorkspace';

/*
 * Complete personal drafts (POST/GET /api/v1/personal/drafts/{id}). Each save is an immutable
 * snapshot named by a client UUID: a lost response is retried with the same UUID and body (the
 * service replays it), an edit gets a new UUID that names its predecessor, and a second successor of
 * one predecessor is refused with 409. Totals in the response are the service's; the browser does
 * no money arithmetic.
 */

export type DraftContent = components['schemas']['DraftContent'];
export type CompleteDraft = {status: 'complete'; snapshot: {version: number; content: DraftContent; totals: Totals}; next_draft_id: string | null};
export type StoredDraft = CompleteDraft | {status: 'legacy'};

const PATH = '/api/v1/personal/drafts/';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_FOLLOW = 25;

/** Why a cloud step failed, each with one recovery path in the UI. */
export type CloudFailure =
  | 'session'      // 401: no active session for this account
  | 'assurance'    // 403: the account needs its second factor (or the session was revoked)
  | 'missing'      // 404: the record (or the predecessor) is not in this account
  | 'conflict'     // 409: another revision already follows this one
  | 'invalid'      // 422: content the service will not accept
  | 'too-large'    // 413
  | 'unavailable'  // 503 or another server failure
  | 'offline';     // no response

export class CloudError extends Error {
  constructor(readonly failure: CloudFailure) {
    super(failure);
    this.name = 'CloudError';
  }
}

export function failureFor(error: unknown): CloudFailure {
  if (error instanceof CloudError) return error.failure;
  if (!(error instanceof ApiError)) return 'unavailable';
  switch (error.status) {
    case 0: return 'offline';
    case 401: return 'session';
    case 403: return 'assurance';
    case 404: return 'missing';
    case 409: return 'conflict';
    case 413: return 'too-large';
    case 422: return 'invalid';
    default: return 'unavailable';
  }
}

/* ---- Response guards ---------------------------------------------------------------------- */

function isContent(v: unknown): v is DraftContent {
  return isObject(v) && typeof v.client_name === 'string' && isInt(v.payment_terms_days) &&
    isObject(v.invoice) && isCurrencyCode(v.invoice.currency) && Array.isArray(v.invoice.items) && v.invoice.items.length > 0 &&
    v.invoice.items.every(item => isObject(item) && typeof item.description === 'string' && typeof item.quantity === 'string' && typeof item.unit_price === 'string');
}

export function isCompleteDraft(v: unknown): v is CompleteDraft {
  if (!isObject(v) || (v.status !== undefined && v.status !== 'complete') || !isObject(v.snapshot)) return false;
  const {snapshot} = v;
  if (!isInt(snapshot.version) || snapshot.version < 1 || !isContent(snapshot.content)) return false;
  const currency = snapshot.content.invoice.currency;
  return isTotals(snapshot.totals, currency, snapshot.content.invoice.items.length) &&
    (v.next_draft_id === undefined || v.next_draft_id === null || (typeof v.next_draft_id === 'string' && UUID.test(v.next_draft_id)));
}

const isStored = (v: unknown): v is StoredDraft => isCompleteDraft(v) || (isObject(v) && v.status === 'legacy' && Object.keys(v).length === 1);

/* ---- Requests ----------------------------------------------------------------------------- */

/** Bearer for the account that owns this view; a different signed-in account never receives its data. */
async function authHeaders(owner: string): Promise<Record<string, string>> {
  if (!workspace) throw new CloudError('unavailable');
  const {data} = await workspace.auth.getSession();
  const session = data.session;
  if (!session || session.user.id !== owner) throw new CloudError('session');
  return {Authorization: 'Bearer ' + session.access_token, 'X-Vayad-Workspace': 'personal'};
}

/** One 401 refreshes the session and tries again (same UUID and body); a second is final. */
async function withSession<T>(owner: string, send: (headers: Record<string, string>) => Promise<T>): Promise<T> {
  try {
    return await send(await authHeaders(owner));
  } catch (error) {
    if (!(error instanceof ApiError && error.status === 401) || !workspace) throw error;
    const {data, error: refreshError} = await workspace.auth.refreshSession();
    if (refreshError || data.session?.user.id !== owner) throw new CloudError('session');
    return send(await authHeaders(owner));
  }
}

export function saveCompleteDraft(owner: string, id: string, content: DraftContent, signal: AbortSignal): Promise<CompleteDraft> {
  return withSession(owner, headers => postJson(PATH + id, content, isCompleteDraft, signal, headers));
}

export function readStoredDraft(owner: string, id: string, signal: AbortSignal): Promise<StoredDraft> {
  if (!UUID.test(id)) return Promise.reject(new CloudError('missing'));
  return withSession(owner, headers => getJson(PATH + id, isStored, signal, headers));
}

/** Follows next_draft_id to the newest revision (on explicit user action only). */
export async function readLatest(owner: string, id: string, signal: AbortSignal): Promise<{id: string; draft: CompleteDraft}> {
  let currentId = id;
  for (let hop = 0; hop < MAX_FOLLOW; hop++) {
    const stored = await readStoredDraft(owner, currentId, signal);
    if (stored.status === 'legacy') throw new CloudError('missing');
    if (!stored.next_draft_id) return {id: currentId, draft: stored};
    currentId = stored.next_draft_id;
  }
  throw new CloudError('unavailable');
}

/* ---- Content mapping ---------------------------------------------------------------------- */

/** Branding and sender details captured at the first cloud save of a draft that has none yet. */
export interface Capture { sender?: DraftParty; presentation?: DraftPresentation }

const present = (value: string) => value.trim() !== '';
const compact = <T extends Record<string, unknown>>(value: T): Partial<T> =>
  Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined && v !== '')) as Partial<T>;

/** What a draft saves: everything it carries plus the edited fields; absent optional fields stay absent. */
export function contentFor(draft: Draft, capture: Capture, previousId: string | null): DraftContent {
  const {carried} = draft;
  const sender = carried.captured ? carried.sender : carried.sender ?? capture.sender;
  const presentation = carried.captured ? carried.presentation : carried.presentation ?? capture.presentation;
  // A saved snapshot without customer details stays without them unless an email is added.
  const customer = carried.customer || present(draft.customerEmail) || (!carried.captured && present(draft.clientName))
    ? {...carried.customer, name: draft.clientName.trim(), email: draft.customerEmail.trim()} : undefined;
  const terms = carried.terms?.days === draft.termsDays ? carried.terms.text : termsLabel(draft.termsDays);
  return {
    client_name: draft.clientName.trim(),
    payment_terms_days: draft.termsDays as DraftContent['payment_terms_days'],
    ...(previousId ? {previous_draft_id: previousId} : {}),
    ...(sender ? {sender: compact(sender)} : {}),
    ...(customer ? {customer: compact(customer)} : {}),
    ...(present(draft.draftNumber) ? {draft_number: draft.draftNumber.trim()} : {}),
    ...(present(draft.reference) ? {reference: draft.reference.trim()} : {}),
    ...(present(draft.paymentInstructions) ? {payment_instructions: draft.paymentInstructions.trim()} : {}),
    ...(presentation ? {presentation} : {}),
    ...(carried.custom_fields ? {custom_fields: carried.custom_fields} : {}),
    invoice: {
      ...draftPayload(draft),
      issue_date: draft.issueDate,
      due_date: addDays(draft.issueDate, draft.termsDays),
      terms,
      notes: draft.notes,
    },
  } as DraftContent;
}

/** JSON with sorted keys, so equal content always serializes identically. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (isObject(value)) return '{' + Object.keys(value).sort().filter(k => value[k] !== undefined).map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
  return JSON.stringify(value) ?? 'null';
}

/** Identity of one request (a retry may reuse the UUID only while this is unchanged). */
export const requestKey = (content: DraftContent): string => canonical(content);

/** Values the service treats as "not set" and may echo either way ('' text, null, false, '0' rates). */
const UNSET = new Set<unknown>(['', null, false, undefined]);
const DEFAULT_ZERO = new Set(['discount_percent', 'tax_percent']);

function meaning(value: unknown, key = ''): unknown {
  if (Array.isArray(value)) return value.map(item => meaning(item));
  if (!isObject(value)) return value;
  const entries = Object.entries(value).flatMap(([k, v]): Array<[string, unknown]> => {
    const normal = meaning(v, k);
    if (UNSET.has(normal) || (DEFAULT_ZERO.has(k) && normal === '0')) return [];
    if (isObject(normal) && Object.keys(normal).length === 0 && key !== 'invoice') return [];
    return [[k, normal]];
  });
  return Object.fromEntries(entries);
}

/**
 * Identity of the content without its revision link: equal keys mean nothing changed since the save.
 * Compares meaning, so a snapshot the service echoes with its defaults filled in still matches.
 */
export function contentKey(content: DraftContent): string {
  const {previous_draft_id: _previous, ...rest} = content;
  return canonical(meaning(rest));
}

/** The carried part of a saved request, so later revisions keep the same captured branding. */
export function carriedFrom(content: DraftContent): CarriedContent {
  return parseCarried({
    sender: content.sender, presentation: content.presentation, customer: content.customer,
    custom_fields: content.custom_fields, terms: {days: content.payment_terms_days, text: content.invoice.terms ?? ''}, captured: true,
  });
}

/** Restores every supported field of a snapshot into the editor. */
export function draftFromContent(content: DraftContent): Draft {
  const {invoice} = content;
  const base = blankDraft(invoice.currency, content.payment_terms_days);
  return {
    ...base,
    currency: invoice.currency,
    clientName: content.client_name,
    issueDate: invoice.issue_date ?? base.issueDate,
    notes: invoice.notes ?? '',
    customerEmail: content.customer?.email ?? '',
    reference: content.reference ?? '',
    draftNumber: content.draft_number ?? '',
    paymentInstructions: content.payment_instructions ?? '',
    carried: carriedFrom(content),
    lines: invoice.items.map((item, id) => ({
      ...blankLine(id),
      description: item.description, quantity: item.quantity, unit: item.unit ?? '', unit_price: item.unit_price,
      discount_percent: item.discount_percent ?? '0', discount_amount: item.discount_amount ?? '',
      tax_percent: item.tax_percent ?? '0', tax_inclusive: item.tax_inclusive === true,
    })),
  };
}

/** Opens a complete snapshot, linked so the next save appends to it. */
export function openComplete(id: string, stored: CompleteDraft): Draft {
  const draft = draftFromContent(stored.snapshot.content);
  return {...draft, cloud: {baseId: id, version: stored.snapshot.version, savedKey: contentKey(stored.snapshot.content),
    pendingId: null, pendingKey: null, legacyId: null, nextId: stored.next_draft_id}};
}

/** An older record keeps only currency, quantities and prices; nothing else is invented. */
export function openLegacy(row: SavedDraft, termsDays: number): Draft {
  const base = blankDraft(row.currency, termsDays);
  return {...base, lines: row.items.map((item, id) => ({...blankLine(id), quantity: item.quantity, unit_price: item.unit_price})),
    cloud: {baseId: null, version: null, savedKey: null, pendingId: null, pendingKey: null, legacyId: row.id, nextId: null}};
}
