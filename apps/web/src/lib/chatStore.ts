import {isObject} from './api';

/* Chats stay on this device, one list per account, and leave with the account's other device records. The
   person's answer about AI is part of the same record, so signing out or clearing it asks again. */
export const chatsKey = (owner: string) => 'vayad.chats.' + owner;
/** Leaves room for the open draft, which shares this storage and matters more. */
const MAX_STORED_CHARS = 900_000;

interface Stored { chats: readonly unknown[]; ai: boolean }

function read(owner: string): Stored {
  try {
    const value = JSON.parse(localStorage.getItem(chatsKey(owner)) ?? '[]') as unknown;
    // Until AI is allowed the record is only the list, as earlier versions wrote it.
    if (Array.isArray(value)) return {chats: value, ai: false};
    if (isObject(value) && Array.isArray(value.chats)) return {chats: value.chats, ai: value.ai === true};
  } catch { /* unreadable: start again */ }
  return {chats: [], ai: false};
}

function write(owner: string, {chats, ai}: Stored): boolean {
  const pack = (kept: readonly unknown[]) => JSON.stringify(ai ? {ai, chats: kept} : kept);
  for (let keep = chats.length; keep > 0; keep--) {
    const value = pack(chats.slice(0, keep));
    if (value.length > MAX_STORED_CHARS) continue;
    try { localStorage.setItem(chatsKey(owner), value); return true; } catch { /* full: keep fewer */ }
  }
  try {
    if (ai) localStorage.setItem(chatsKey(owner), pack([]));
    else localStorage.removeItem(chatsKey(owner));
  } catch { return false; }
  return chats.length === 0;
}

export const readChats = (owner: string): readonly unknown[] => read(owner).chats;
/** Saves the newest chats that fit. Reports false when the device refuses to store anything. */
export const writeChats = (owner: string, chats: readonly unknown[]): boolean => write(owner, {chats, ai: read(owner).ai});

/** Whether this account allowed Aries to send its messages to the AI provider. */
export const readAiChoice = (owner: string): boolean => read(owner).ai;
export const writeAiChoice = (owner: string, ai: boolean): boolean => write(owner, {chats: read(owner).chats, ai});
