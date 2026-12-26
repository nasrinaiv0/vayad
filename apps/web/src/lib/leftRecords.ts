/* What a person leaves on a device when nobody was there to clear it: the page was closed when their sign-in ended. */
import {workspace} from '../utils/supabase/client';

// Every kind of record for an account is kept under `vayad.<kind>.<account>`, also a kind that is added later.
const RECORD = /^vayad\.[^.]+\.(?:demo\.)?([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i;

/** Forgets the drafts, clients, chats and business details of every account except this one. */
export function forgetAccounts(except?: string): void {
  try {
    for (const key of Object.keys(localStorage)) {
      const owner = RECORD.exec(key)?.[1];
      if (owner && owner !== except) localStorage.removeItem(key);
    }
  } catch { /* storage unavailable */ }
}

/** Whether this account wrote anything on this device. When that can't be read, it may have. */
export function hasRecords(owner: string): boolean {
  try { return Object.keys(localStorage).some(key => RECORD.exec(key)?.[1] === owner); } catch { return true; }
}

// Sent when a person signs out and when the server refuses a saved sign-in, never because of a lost connection. So an
// offline start keeps an unsaved draft.
workspace?.auth.onAuthStateChange(event => { if (event === 'SIGNED_OUT') forgetAccounts(); });
