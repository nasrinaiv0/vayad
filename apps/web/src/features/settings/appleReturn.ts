/* Apple's page sends the browser back to `/?apple_code=…&apple_state=…#settings/delete`, through the API's callback. The
   code works once, and only the server can use it. What this tab asked for stays in this tab. */
import {hasFields, isString} from '../../lib/api';

export type AppleReturn = {kind: 'none' | 'denied' | 'failed'} | {kind: 'code'; code: string};
interface Pending {state: string; owner: string; request: string; at: number}

const KEY = 'vayad.apple.pending';
const PARTS = ['apple_code', 'apple_state', 'apple_result'];
// Apple's code lasts five minutes. The rest is time to sign in there.
const PENDING_MS = 15 * 60 * 1000;
const isPending = (value: unknown): value is Pending => hasFields(value, {
  state: isString, owner: isString, request: isString, at: at => typeof at === 'number'});

/** Apple's page for this request. The state proves that the answer belongs to what this tab asked. */
export function goToApple(address: string, owner: string, request: string): void {
  const url = new URL(address);
  if (url.origin !== 'https://appleid.apple.com') throw new Error('Not Apple’s page');
  const state = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  sessionStorage.setItem(KEY, JSON.stringify({state, owner, request, at: Date.now()} satisfies Pending));
  url.searchParams.set('state', state);
  location.assign(url);
}

function takePending(): Pending | null {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? 'null');
    sessionStorage.removeItem(KEY);
    return isPending(value) ? value : null;
  } catch { return null; }
}

/** Reads the answer once and takes it out of the address, so it never stays in history or a shared link. */
export function takeAppleReturn(owner: string, request: string): AppleReturn {
  const url = new URL(location.href);
  const query = url.searchParams;
  if (!PARTS.some(part => query.has(part))) return {kind: 'none'};
  const [code, state, result] = PARTS.map(part => query.get(part));
  for (const part of PARTS) query.delete(part);
  history.replaceState(history.state, '', url);
  const pending = takePending();
  if (result === 'denied') return {kind: 'denied'};
  const mine = pending && pending.state === state && pending.owner === owner && pending.request === request && Date.now() - pending.at < PENDING_MS;
  return code && mine ? {kind: 'code', code} : {kind: 'failed'};
}
