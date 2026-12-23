import {mailReturnKeys, validReturnCode} from '../account/signInReturn';
import type {MailProvider} from './mailApi';

/**
 * The provider sends the browser back through the API callback to
 * `/?mail_provider=…&mail_code=…&mail_state=…#settings/connected`. The code is read once at
 * startup and removed from the address bar before anything renders, so it never lands in history,
 * bookmarks or shared links. The workspace the request was started from is kept in this tab only.
 */
export type MailReturn =
  | {provider: MailProvider; kind: 'code'; code: string; state: string; workspace: string; owner: string}
  | {provider: MailProvider; kind: 'denied' | 'failed' | 'stale'; workspace: string | null};

type Pending = {provider: MailProvider; workspace: string; owner: string; at: number};

/** A person's own mailbox belongs to no business workspace. It finishes on Connected Accounts. */
export const PERSONAL = 'personal';
/** A person's own mailbox that is being allowed to read clients' emails. It finishes in Automation. */
export const FOLLOW_UPS = 'follow-ups';
const HOME: Partial<Record<string, string>> = {[PERSONAL]: '#settings/connected', [FOLLOW_UPS]: '#automation'};

const PENDING_KEY = 'vayad.mail.pending';
/** Matches the server's ten-minute authorization window. */
const PENDING_MS = 10 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function rememberPending(provider: MailProvider, workspace: string, owner: string): boolean {
  try {
    sessionStorage.setItem(PENDING_KEY, JSON.stringify({provider, workspace, owner, at: Date.now()} satisfies Pending));
    return true;
  } catch { return false; }
}

function takePending(provider: MailProvider): Pending | null {
  try {
    const raw = sessionStorage.getItem(PENDING_KEY);
    sessionStorage.removeItem(PENDING_KEY);
    const value: unknown = raw ? JSON.parse(raw) : null;
    if (typeof value !== 'object' || value === null) return null;
    const p = value as Record<string, unknown>;
    if (p.provider !== provider || typeof p.workspace !== 'string' || (!Object.hasOwn(HOME, p.workspace) && !UUID.test(p.workspace)) ||
      typeof p.owner !== 'string' || typeof p.at !== 'number' || !Number.isSafeInteger(p.at) || p.at > Date.now() || Date.now() - p.at >= PENDING_MS) return null;
    return {provider, workspace: p.workspace, owner: p.owner, at: p.at};
  } catch { return null; }
}

let captured: MailReturn | null = null;

/** Called once from main.tsx before the first render. */
export function captureMailReturn() {
  const params = new URLSearchParams(window.location.search);
  const provider = params.get('mail_provider');
  const keys = mailReturnKeys;
  if (!keys.some(key => params.has(key))) return;
  const url = new URL(window.location.href);
  for (const key of keys) url.searchParams.delete(key);
  const pending = provider === 'gmail' || provider === 'outlook' ? takePending(provider) : null;
  const home = pending && HOME[pending.workspace];
  if (home) url.hash = home;
  const workspace = pending?.workspace ?? null;
  history.replaceState(history.state, '', url.href);
  if (provider !== 'gmail' && provider !== 'outlook') return;
  const result = params.get('mail_result');
  const code = params.get('mail_code');
  const state = params.get('mail_state');
  if (keys.some(key => params.getAll(key).length > 1) || (result !== null && (code !== null || state !== null))) {
    captured = {provider, kind: 'stale', workspace};
  } else if (result === 'denied' || result === 'failed') captured = {provider, kind: result, workspace};
  else if (result !== null || !validReturnCode(code) || !state || !/^[A-Za-z0-9_-]{43}$/.test(state) || !pending) captured = {provider, kind: 'stale', workspace};
  else captured = {provider, kind: 'code', code, state, workspace: pending.workspace, owner: pending.owner};
}

/** The pending return, handed out once. */
export function takeMailReturn(): MailReturn | null {
  const value = captured;
  captured = null;
  return value;
}

export function peekMailReturn(): MailReturn | null {
  return captured;
}
