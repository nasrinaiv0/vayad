import type {components} from '../../schema';
import {ApiError, isObject} from '../../lib/api';
import {personalRequest} from '../../lib/personalRecords';
import {NAVIGATE_LABEL, type NavigateTarget, type Proposal} from './proposal';

/* Aries AI: POST /api/v1/assistant/propose. The server sends only the message, home currency and
   today's date to the model and returns one validated proposal; the reply is validated again here. */

type Reply = components['schemas']['AssistantReply'];
const TARGETS: readonly NavigateTarget[] = ['invoices', 'clients', 'templates', 'automation'];
const QUANTITY = /^(0|[1-9]\d{0,5})(\.\d{1,3})?$/;
const PRICE = /^(0|[1-9]\d{0,8})(\.\d{1,4})?$/;
const text = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v);

function isReply(v: unknown): v is Reply {
  if (!isObject(v) || v.source !== 'model' || !isObject(v.proposal)) return false;
  const p = v.proposal;
  switch (p.kind) {
    case 'draft': return text(p.client, 120) && text(p.description, 120) && p.description !== '' && typeof p.quantity === 'string' &&
      QUANTITY.test(p.quantity) && text(p.unit, 16) && typeof p.unit_price === 'string' && PRICE.test(p.unit_price);
    case 'navigate': return TARGETS.some(t => t === p.target);
    case 'answer': return typeof p.text === 'string' && p.text.length > 0 && p.text.length <= 600;
    case 'unknown': return true;
    default: return false;
  }
}

/** Why the live assistant could not answer; the dialog then shows the on-device suggestion instead. */
export type LiveFailure = 'session' | 'limit' | 'unavailable';

export function failureOf(error: unknown): LiveFailure {
  if (error instanceof ApiError && (error.status === 401 || error.status === 403)) return 'session';
  if (error instanceof ApiError && error.status === 429) return 'limit';
  return 'unavailable';
}

/** The model's client name matched to a known client, so drafts land on existing records. */
function matchClient(name: string, known: readonly string[]): string {
  const wanted = name.trim().toLocaleLowerCase();
  return known.find(k => k.toLocaleLowerCase() === wanted) ?? name.trim();
}

export async function askAries(owner: string, message: string, currency: string, knownClients: readonly string[], signal: AbortSignal): Promise<Proposal> {
  const now = new Date();
  const today = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const reply = await personalRequest(owner, '/api/v1/assistant/propose', 'POST', isReply, signal, {message, currency, today});
  const p = reply.proposal;
  switch (p.kind) {
    case 'draft': return {kind: 'draft', client: matchClient(p.client, knownClients), description: p.description, quantity: p.quantity, unit: p.unit, unitPrice: p.unit_price};
    case 'navigate': return {kind: 'navigate', target: p.target, label: NAVIGATE_LABEL[p.target]};
    case 'answer': return {kind: 'answer', text: p.text};
    case 'unknown': return {kind: 'unknown'};
  }
}
