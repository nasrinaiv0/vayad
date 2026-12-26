import {versionKey} from './deviceRecords';

/* The reminders someone planned on the map. Kept on this device with the account's other records, and gone with them. */
export const mapKey = (owner: string) => 'vayad.reminder-map.' + owner;

/** Logging out or clearing the records gives an account a new version, so an older plan no longer counts. */
const versionOf = (owner: string) => localStorage.getItem(versionKey(owner)) ?? '';

export function readMap(owner: string): unknown {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(mapKey(owner)) ?? 'null');
    if (Array.isArray(stored) && stored[0] === versionOf(owner)) return stored[1];
    localStorage.removeItem(mapKey(owner));
  } catch { /* unreadable: start again */ }
  return undefined;
}
/** Says whether the device kept it. */
export function writeMap(owner: string, map: unknown): boolean {
  try { localStorage.setItem(mapKey(owner), JSON.stringify([versionOf(owner), map])); return true; } catch { return false; }
}
