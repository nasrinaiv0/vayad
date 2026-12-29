/* What an account leaves on a device. It goes when the person logs out or someone else gets a place here. A sign-in that ends by
   itself takes nothing: the records stay locked until the same person signs in again. */
import {releaseActiveSlot} from '../features/account/deviceAccounts';
import {workspace} from '../utils/supabase/client';

// Every kind of record for an account is kept under `vayad.<kind>.<account>`, also a kind that is added later.
const RECORD = /^vayad\.([^.]+)\.(?:demo\.)?([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i;
const NOTE = /^vayad\..+\.([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i;
let leaving = false;

/** Whether the person is logging out, or did, and nobody has signed in since. */
export const isLeaving = () => leaving;

/** Forgets the drafts, clients, chats and business details of every account except this one. */
export function forgetAccounts(except?: string): void {
  leaving = except === undefined;
  removeRecords(owner => owner !== except);
}

export function forgetSuspendedAccount(id: string): void {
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

export function hasDeviceRecords(): boolean {
  try { return Object.keys(localStorage).some(key => RECORD.test(key)); } catch { return true; }
}

/** Whether this account wrote anything on this device. When that can't be read, it may have. */
export function hasRecords(owner: string): boolean {
  try { return Object.keys(localStorage).some(key => RECORD.exec(key)?.[2] === owner); } catch { return true; }
}

interface Departure {keepSpot:boolean; complete:boolean}
let departure:Departure|undefined;

// The SDK clears the local session before attempting remote revocation, which can fail
// offline or return after a new sign-in. Clean up once, at the local boundary.
function left(attempt:Departure) {
  if (departure !== attempt || attempt.complete) return;
  attempt.complete = true;
  if (!attempt.keepSpot) releaseActiveSlot();
  forgetAccounts();
}

workspace?.auth.onAuthStateChange(event => {
  if (event === 'SIGNED_OUT' && departure) left(departure);
});

export async function leaveForGood(end: () => Promise<boolean>, keepSpot=false): Promise<boolean> {
  if (departure && !departure.complete) return false;
  const attempt:Departure = {keepSpot,complete:false};
  departure = attempt;
  leaving = true;
  try {
    if (await end()) left(attempt);
    return attempt.complete;
  } catch (error) {
    if (attempt.complete) return true;
    throw error;
  } finally {
    if (departure === attempt) {
      if (!attempt.complete) leaving = false;
      departure = undefined;
    }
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
