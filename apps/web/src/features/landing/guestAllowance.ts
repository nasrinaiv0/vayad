import {useSyncExternalStore} from 'react';
import {ApiError} from '../../lib/api';

// A single slot holds the retry key until the service issues a PDF. No invoice data is persisted.
const SLOT = 'vayad.guest-pdf.v1';
const UUID4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const changes = new EventTarget();
let usedHere = false;

function spent() {
  try { return usedHere || localStorage.getItem(SLOT) === 'used'; }
  catch { return usedHere; }
}

function subscribe(listener: () => void) {
  window.addEventListener('storage', listener);
  changes.addEventListener('used', listener);
  return () => {
    window.removeEventListener('storage', listener);
    changes.removeEventListener('used', listener);
  };
}

export const useGuestSpent = () => useSyncExternalStore(subscribe, spent);
export class GuestStorageError extends Error {}

/** Serialize only key creation. The server decides which of two concurrent invoices wins. */
export async function guestKey(signal: AbortSignal): Promise<string> {
  try {
    return await navigator.locks.request(SLOT, {signal}, () => {
      const current = localStorage.getItem(SLOT);
      if (usedHere || current === 'used') throw new ApiError('Guest PDF already used', 409);
      if (current !== null) {
        if (!UUID4.test(current)) throw new GuestStorageError();
        return current;
      }
      const key = crypto.randomUUID();
      localStorage.setItem(SLOT, key);
      if (localStorage.getItem(SLOT) !== key) throw new GuestStorageError();
      return key;
    });
  } catch (error) {
    if (error instanceof ApiError || signal.aborted) throw error;
    throw new GuestStorageError();
  }
}

export function spendGuestPdf() {
  usedHere = true;
  try { localStorage.setItem(SLOT, 'used'); }
  catch { /* The existing key still identifies this claim at the service. Keep the file available. */ }
  changes.dispatchEvent(new Event('used'));
}
