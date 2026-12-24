/* Which notifications an account has already looked at. Kept on this device with its other records. */
export const seenKey = (owner: string) => 'vayad.seen-notices.' + owner;
const KEPT = 400;

export function readSeen(owner: string): ReadonlySet<string> {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(seenKey(owner)) ?? '[]');
    return new Set(Array.isArray(stored) ? stored.filter(id => typeof id === 'string') : []);
  } catch { return new Set(); }
}

/** Forgets the oldest first. Without storage, notices are only seen until the page closes. */
export function writeSeen(owner: string, seen: ReadonlySet<string>): void {
  try { localStorage.setItem(seenKey(owner), JSON.stringify([...seen].slice(-KEPT))); } catch { /* full or unavailable */ }
}
