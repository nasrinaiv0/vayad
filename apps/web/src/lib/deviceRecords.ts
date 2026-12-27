import {createContext, useContext} from 'react';
import {fixtureWorkspace} from '../utils/supabase/client';

// This random version invalidates outstanding writes. It never authorizes an account.
// Remove it along with the owner's working records at logout.
export const versionKey = (owner:string) => 'vayad.record-version.' + owner;

/** What was typed on a page and not saved yet, one entry per page. */
export const unsavedKey = (owner: string) => 'vayad.unsaved.' + owner;

export function openDeviceRecords(owner:string):string {
  const key = versionKey(owner);
  const version = localStorage.getItem(key);
  if (version) return version;
  // Reserve space now so a reset can replace a fixed-size version at full quota.
  const initial = crypto.randomUUID();
  localStorage.setItem(key, initial);
  return initial;
}

interface Access {
  assertCurrent: () => void;
  invalidate: () => void;
}

export function deviceAccess(owner:string, version:string, hasCurrentSession:(owner:string)=>boolean, onChange:(version:string)=>void):Access {
  const key = versionKey(owner);
  // Read synchronously. A storage event can arrive after a timer, pagehide or file picker.
  function assertCurrent() {
    if (!hasCurrentSession(owner) || localStorage.getItem(key) !== version) throw new Error('Device data has changed.');
  }
  return {
    assertCurrent,
    invalidate() {
      assertCurrent();
      const next = crypto.randomUUID();
      localStorage.setItem(key, next);
      onChange(next);
    },
  };
}

/* A sign-in that is refused or runs out locks the records at once. What was typed in the last moment is stored just
   before that, while writing is still allowed, because the same person comes back for it. */
const waiting = new Set<() => void>();
export function beforeLock(store: () => void): () => void {
  waiting.add(store);
  return () => { waiting.delete(store); };
}
export const storeBeforeLock = () => waiting.forEach(store => store());

export const DeviceRecordContext = createContext<Access | null>(null);
const fixtureAccess = {assertCurrent() {}, invalidate() {}};

export function useDeviceRecords() {
  const access = useContext(DeviceRecordContext);
  if (fixtureWorkspace) return fixtureAccess;
  if (!access) throw new Error('No device access.');
  return access;
}
