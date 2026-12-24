/* Chats stay on this device, one list per account, and leave with the account's other device records. */
export const chatsKey = (owner: string) => 'vayad.chats.' + owner;
/** Leaves room for the open draft, which shares this storage and matters more. */
const MAX_STORED_CHARS = 900_000;

export function readChats(owner: string): unknown {
  try { return JSON.parse(localStorage.getItem(chatsKey(owner)) ?? '[]') as unknown; } catch { return []; }
}

/** Saves the newest chats that fit. Reports false when the device refuses to store anything. */
export function writeChats(owner: string, chats: readonly unknown[]): boolean {
  for (let keep = chats.length; keep > 0; keep--) {
    const value = JSON.stringify(chats.slice(0, keep));
    if (value.length > MAX_STORED_CHARS) continue;
    try { localStorage.setItem(chatsKey(owner), value); return true; } catch { /* full: keep fewer */ }
  }
  try { localStorage.removeItem(chatsKey(owner)); } catch { return false; }
  return chats.length === 0;
}
