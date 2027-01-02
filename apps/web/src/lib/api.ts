/* Typed, validated network boundary. Every response is checked at runtime before use. */

export type Guard<T> = (value: unknown) => value is T;

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'ApiError';
  }
}

// The account gate is the single subscriber. Never put a token on a DOM event,
// in a toast, or in persistent state when a private endpoint rejects a session.
let onDenied: ((token: string, status:number) => void) | undefined;
export function observeSessionDenial(handler: (token: string, status:number) => void) {
  onDenied = handler;
  return () => { if (onDenied === handler) onDenied = undefined; };
}
export function checkSessionResponse(response: Response, token: string, signal?: AbortSignal | null) {
  if ((response.status === 401 || response.status === 423) && !signal?.aborted) onDenied?.(token, response.status);
}

const TIMEOUT_MS = 8000;
/** An AI provider answers more slowly. Each limit sits just above the server's own. */
const SLOW_MS: ReadonlyMap<string, number> = new Map([
  ['/api/v1/assistant/chat', 28_000], ['/api/v1/assistant/terms', 28_000],
  ['/api/v1/assistant/propose', 16_000], ['/api/v1/designs/generate', 20_000], ['/api/v1/designs/background', 30_000],
  ['/api/v1/draft/email', 25_000], ['/api/v1/mailboxes/password', 25_000],
  ['/api/v1/follow-ups/mailboxes', 30_000], // opens the inbox once
  ['/api/v1/account/deletion/apple', 15_000], ['/api/v1/store/verify', 30_000],
  ['/api/v1/mailboxes/gmail/complete', 20_000], ['/api/v1/mailboxes/outlook/complete', 20_000],
]);

interface Init { method: 'GET' | 'POST' | 'DELETE' | 'PUT'; headers?: Record<string, string>; body?: string }

async function request<T>(url: string, guard: Guard<T>, init: Init, signal?: AbortSignal, token?: string): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), SLOW_MS.get(url.replace(/\/mailboxes\/[0-9a-f-]{36}$/, '/mailboxes')) ?? TIMEOUT_MS);
  const forward = () => controller.abort();
  if (signal?.aborted) controller.abort();
  signal?.addEventListener('abort', forward, {once: true});
  try {
    const response = await fetch(url, {...init, signal: controller.signal, cache: 'no-store', credentials: 'omit', redirect: 'error'});
    if (token) checkSessionResponse(response, token, controller.signal);
    if (!response.ok) {
      let detail = '';
      try {
        const body: unknown = await response.json();
        if (isObject(body) && typeof body.detail === 'string') detail = body.detail;
      } catch { /* Non-JSON error body: fall back to the status text below. */ }
      throw new ApiError(detail || (response.status === 404 ? 'Not found' : 'Request failed'), response.status);
    }
    const value: unknown = response.status === 204 ? undefined : await response.json();
    if (!guard(value)) throw new ApiError('Unexpected response from the server', 502);
    return value;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (signal?.aborted) throw error;
    throw new ApiError(navigator.onLine ? 'The service did not respond. Try again.' : 'You are offline.', 0);
  } finally {
    window.clearTimeout(timer);
    signal?.removeEventListener('abort', forward);
  }
}

export function getJson<T>(url: string, guard: Guard<T>, signal?: AbortSignal): Promise<T> {
  return request(url, guard, {method: 'GET'}, signal);
}

export function postJson<T>(url: string, body: unknown, guard: Guard<T>, signal?: AbortSignal): Promise<T> {
  return request(url, guard, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)}, signal);
}

export function privateJson<T>(url: string, token: string, method: Init['method'], guard: Guard<T>, signal: AbortSignal, body?: unknown, workspaceId = 'personal'): Promise<T> {
  const headers = {Authorization: 'Bearer ' + token, 'X-Vayad-Workspace': workspaceId};
  return request(url, guard, body === undefined ? {method, headers} : {
    method, headers: {...headers, 'Content-Type': 'application/json'}, body: JSON.stringify(body),
  }, signal, token);
}

export function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

/* ---- Small structural validators ----------------------------------------------------- */

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
export const isString = (value: unknown): value is string => typeof value === 'string';
export const isInt = (value: unknown): value is number => Number.isSafeInteger(value);
export const isDecimal = (value: unknown): value is string => typeof value === 'string' && /^-?\d{1,16}(\.\d{1,2})?$/.test(value);
export function hasFields(value: unknown, fields: Record<string, (v: unknown) => boolean>): value is Record<string, unknown> {
  return isObject(value) && Object.entries(fields).every(([key, check]) => check(value[key]));
}
export function isArrayOf<T>(value: unknown, item: (v: unknown) => v is T): value is T[] {
  return Array.isArray(value) && value.every(item);
}
export const nullable = (check: (v: unknown) => boolean) => (value: unknown) => value === null || check(value);
