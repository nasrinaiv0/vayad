/* What an account leaves on a device. It goes when the person logs out or someone else gets a place here. A sign-in that ends by
   itself takes nothing: the records stay locked until the same person signs in again. */
import {prepareSlotRelease} from '../features/account/deviceAccounts';
import {isVaultBlocked} from '../utils/android';
import {workspace} from '../utils/supabase/client';

// Every kind of record for an account is kept under `vayad.<kind>.<account>`, also a kind that is added later.
const RECORD = /^vayad\.([^.]+)\.(?:demo\.)?([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i;
const NOTE = /^vayad\..+\.([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i;

/** Forgets the drafts, clients, chats and business details of every account except this one. */
export function forgetAccounts(except: string): void {
  removeRecords(owner => owner !== except);
}

export function forgetAccount(id: string): void {
  removeRecords(owner => owner === id);
}

function removeRecords(matches: (owner:string)=>boolean): void {
  try {
    for (const key of Object.keys(localStorage)) {
      const owner = RECORD.exec(key)?.[2];
      if (owner && matches(owner)) localStorage.removeItem(key);
    }
  } catch { /* storage unavailable */ }
  // What a tab notes about an account for one visit ends in the account too.
  try {
    for (const key of Object.keys(sessionStorage)) {
      const owner = NOTE.exec(key)?.[1];
      if (owner && matches(owner)) sessionStorage.removeItem(key);
    }
  } catch { /* storage unavailable */ }
}

export function hasDeviceRecords(except?: string): boolean {
  try {
    return Object.keys(localStorage).some(key => {
      const owner = RECORD.exec(key)?.[2];
      return owner !== undefined && owner !== except;
    });
  } catch { return true; }
}

/** Whether this account wrote anything on this device. When that can't be read, it may have. */
export function hasRecords(owner: string): boolean {
  try { return Object.keys(localStorage).some(key => RECORD.exec(key)?.[2] === owner); } catch { return true; }
}

interface Departure {owner:string; release:(()=>void)|undefined; complete:boolean}
let departure:Departure|undefined;

// The SDK clears the local session before attempting remote revocation, which can fail
// offline or return after a new sign-in. Clean up once, at the local boundary.
function left(attempt:Departure) {
  // A failed Keystore read can look like an empty session to the SDK.
  if (departure !== attempt || attempt.complete || isVaultBlocked()) return;
  attempt.complete = true;
  attempt.release?.();
  forgetAccount(attempt.owner);
}

workspace?.auth.onAuthStateChange(event => {
  if (event === 'SIGNED_OUT' && departure) left(departure);
});

export async function leaveForGood(owner: string, end: () => Promise<boolean>, keepSpot=false): Promise<boolean> {
  if (!workspace) return false;
  const release = keepSpot ? undefined : await prepareSlotRelease(owner);
  // A tab can still show the outgoing account while another has already signed in.
  const {data,error} = await workspace.auth.getSession();
  if (isVaultBlocked() || (!error && data.session?.user.id !== owner)) return false;
  if (departure && !departure.complete) return false;
  const attempt:Departure = {owner,release,complete:false};
  departure = attempt;
  try {
    if (await end()) left(attempt);
    return attempt.complete;
  } catch (error) {
    if (attempt.complete) return true;
    throw error;
  } finally {
    if (departure === attempt) departure = undefined;
  }
}

/** For the sign-in page: what someone reads when they didn't log out themselves. */
export function endedNotice(): string {
  try {
    const kinds = Object.keys(localStorage).flatMap(key => RECORD.exec(key)?.[1] ?? []);
    if (!kinds.length) return '';
    return 'Your sign-in ended. Sign in again to go on' + (kinds.includes('draft') ? ' with your invoice.' : '.');
  } catch { return ''; }
}
