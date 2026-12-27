import type {components} from '../schema';
import {ApiError, isObject} from './api';
import {addDays, draftPayload, isTotals, termsLabel, type Draft, type PendingDraftSave} from './draft';
import {isDraftCurrency} from './markets';
import {isUuid, personalRequest} from './personalRecords';
import {isSnapshotFields, snapshotFields, type SnapshotFields} from './snapshotFields';

type Content = components['schemas']['DraftContent'];
type Complete = components['schemas']['CompleteDraft'];
type Read = Complete | components['schemas']['LegacyDraft'];
const date = (value: unknown): value is string => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + 'T00:00:00Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};
const terms = (value: unknown): value is Content['payment_terms_days'] =>
  value === 0 || value === 7 || value === 14 || value === 30 || value === 60;

function isContent(content: unknown): content is Content {
  if (!isObject(content)) return false;
  const invoice = content.invoice;
  return typeof content.client_name === 'string' && terms(content.payment_terms_days) && isObject(invoice) &&
    isDraftCurrency(invoice.currency) && date(invoice.issue_date) && date(invoice.due_date) &&
    addDays(invoice.issue_date, content.payment_terms_days) === invoice.due_date &&
    typeof invoice.notes === 'string' && typeof invoice.terms === 'string' &&
    Array.isArray(invoice.items) && invoice.items.length > 0 && invoice.items.length <= 50 &&
    invoice.items.every(item => isObject(item) &&
      ['description', 'unit', 'quantity', 'unit_price', 'discount_percent', 'tax_percent'].every(key => typeof item[key] === 'string') &&
      (item.tax_inclusive === undefined || typeof item.tax_inclusive === 'boolean') &&
      (item.discount_amount == null || typeof item.discount_amount === 'string')) &&
    (content.previous_draft_id == null || isUuid(content.previous_draft_id)) && isSnapshotFields(content);
}

function isComplete(value: unknown): value is Complete {
  if (!isObject(value) || value.status !== 'complete' || !(value.next_draft_id == null || isUuid(value.next_draft_id)) ||
    !isObject(value.snapshot) || value.snapshot.version !== 1 || !isContent(value.snapshot.content)) return false;
  const {invoice} = value.snapshot.content;
  return isTotals(value.snapshot.totals, invoice.currency, invoice.items.map(item => item.tax_inclusive === true));
}

export function contentFor(draft: Draft, fields: SnapshotFields): Content {
  const customer = fields.customer ? {...fields.customer, name: draft.clientName} : null;
  return {...snapshotFields(fields), customer, client_name: draft.clientName,
    payment_terms_days: terms(draft.termsDays) ? draft.termsDays : 30,
    invoice: {...draftPayload(draft), issue_date: draft.issueDate, due_date: addDays(draft.issueDate, draft.termsDays),
      notes: draft.notes, terms: draft.printedTerms ?? termsLabel(draft.termsDays)},
  };
}

async function digest(value: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function contentKey(content: Content): Promise<string> {
  // Use the same field order for freshly submitted and restored canonical objects.
  const ordered = JSON.stringify(content, (_key, value: unknown) => isObject(value)
    ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]])) : value);
  return digest(ordered);
}

async function restoreComplete(id: string, complete: Complete): Promise<Draft> {
  const content = complete.snapshot.content;
  const {invoice} = content;
  const draft: Draft = {
    snapshot: snapshotFields(content), draftOrigin: id, currency: invoice.currency,
    clientName: content.client_name, issueDate: invoice.issue_date!, termsDays: content.payment_terms_days,
    notes: invoice.notes, printedTerms: invoice.terms,
    lines: invoice.items.map((item, index) => ({
      id: index, description: item.description, unit: item.unit, quantity: item.quantity, unit_price: item.unit_price,
      discount_percent: item.discount_percent, tax_percent: item.tax_percent,
      ...(item.discount_amount != null ? {discount_amount: item.discount_amount} : {}),
      ...(item.tax_inclusive ? {tax_inclusive: true} : {}),
    })),
  };
  draft.cloud = {id, savedContent: await contentKey(contentFor(draft, draft.snapshot ?? {}))};
  return draft;
}

function draftPath(id: string): string {
  if (!isUuid(id)) throw new ApiError('This invoice isn’t available.', 404);
  return '/api/v1/personal/drafts/' + id;
}

function readRevision(owner: string, id: string, signal: AbortSignal) {
  return personalRequest(owner, draftPath(id), 'GET',
    (value): value is Read => isComplete(value) || (isObject(value) && value.status === 'legacy'), signal);
}

/** An old revision opens as a new device copy. A later save cannot amend its original chain. */
export async function loadListedDraft(owner: string, id: string, signal: AbortSignal): Promise<Draft | null> {
  const result = await readRevision(owner, id, signal);
  if (result.status === 'legacy') return null;
  const draft = await restoreComplete(id, result);
  if (result.next_draft_id) {
    delete draft.cloud;
    draft.draftOrigin = crypto.randomUUID();
  }
  return draft;
}

export async function loadLatestDraft(owner: string, id: string, signal: AbortSignal): Promise<Draft | null> {
  const visited = new Set<string>();
  let current = id;
  while (!visited.has(current) && visited.size < 100) {
    visited.add(current);
    const result = await readRevision(owner, current, signal);
    if (result.status === 'legacy') {
      if (current === id) return null;
      break;
    }
    if (!result.next_draft_id) return restoreComplete(current, result);
    current = result.next_draft_id;
  }
  throw new ApiError('Open a newer version from Invoices.', 409);
}

export async function planCompleteDraft(owner: string, draft: Draft, fields: SnapshotFields): Promise<PendingDraftSave | null> {
  const content = contentFor(draft, fields);
  const savedContent = await contentKey(content);
  if (draft.cloud?.savedContent === savedContent) return null;
  const seed = await digest(JSON.stringify([owner, draft.draftOrigin, draft.cloud?.id ?? null, savedContent]));
  const id = `${seed.slice(0, 8)}-${seed.slice(8, 12)}-8${seed.slice(13, 16)}-a${seed.slice(17, 20)}-${seed.slice(20, 32)}`;
  return {id, request: {...content, ...(draft.cloud ? {previous_draft_id: draft.cloud.id} : {})}};
}

export async function commitCompleteDraft(owner: string, draft: Draft, pending: PendingDraftSave, signal: AbortSignal): Promise<Draft> {
  const {request} = pending;
  if (!isContent(request) || (request.previous_draft_id ?? undefined) !== draft.cloud?.id) {
    throw new ApiError('This invoice can’t be saved as it is.', 422);
  }
  await personalRequest(owner, draftPath(pending.id), 'POST', isComplete, signal, request);
  return committed(draft, pending.id, request);
}

async function committed({legacy: _legacy, pendingSave: _pending, ...draft}: Draft, id: string, {previous_draft_id: _previous, ...content}: Content): Promise<Draft> {
  return {...draft, cloud: {id, savedContent: await contentKey(content)}};
}

/** The app closed before the answer to a save came. Asks whether the account has it, and answers with the saved invoice and whether it was changed since. */
export async function findCutOffSave(owner: string, draft: Draft, signal: AbortSignal): Promise<{draft: Draft; changed: boolean} | null> {
  const {pendingSave} = draft;
  if (!pendingSave || !isContent(pendingSave.request)) return null;
  const read = await readRevision(owner, pendingSave.id, signal);
  if (read.status !== 'complete') return null;
  const saved = await committed(draft, pendingSave.id, pendingSave.request);
  return {draft: saved, changed: await contentKey(contentFor(saved, saved.snapshot ?? {})) !== saved.cloud?.savedContent};
}

export async function deleteCompleteDraft(owner: string, id: string, signal: AbortSignal): Promise<void> {
  await personalRequest(owner, draftPath(id), 'DELETE', (value): value is undefined => value === undefined, signal);
}

/** The service's own words when payments were recorded for an invoice and its currency changed. */
const CURRENCY_PAID = 'This invoice has recorded payments. Keep its currency, or remove the payments first.';

export function draftFailure(error: unknown): string {
  switch (error instanceof ApiError ? error.status : 0) {
    case 401: return 'Sign in again to open your invoices.';
    case 403: return 'Verify your sign-in in Account security to open your invoices.';
    case 404: return 'This invoice is no longer available.';
    case 409: return 'There is a newer version of this invoice. Your changes are still on this device.';
    case 413: return 'This invoice is too large to save. Use a smaller logo or less text, then try again.';
    case 422: return error instanceof ApiError && error.message === CURRENCY_PAID ? CURRENCY_PAID : 'Check the details, the prices and the items, then save again.';
    default: return 'Your invoices can’t be reached right now. Try again when you’re connected.';
  }
}
