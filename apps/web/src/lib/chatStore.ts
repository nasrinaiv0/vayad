import {isObject} from './api';

/* Chats stay on this device, one list per account, and leave with the account's other device records. The
   person's answer about AI is part of the same record, so signing out or clearing it asks again. */
export const chatsKey = (owner: string) => 'vayad.chats.' + owner;
/** Leaves room for the open draft, which shares this storage and matters more. */
const MAX_STORED_CHARS = 900_000;

/** What the person can allow: the words of a chat, and the looks for designs. Each is asked once for an account. */
export type AiUse = 'answers' | 'designs';
type AiChoices = Readonly<Record<AiUse, boolean>>;
interface Stored { chats: readonly unknown[]; allowed: AiChoices }
const NOTHING: AiChoices = {answers: false, designs: false};

function read(owner: string): Stored {
  try {
    const value = JSON.parse(localStorage.getItem(chatsKey(owner)) ?? '[]') as unknown;
    // Until AI is allowed the record is only the list, as earlier versions wrote it.
    if (Array.isArray(value)) return {chats: value, allowed: NOTHING};
    if (isObject(value) && Array.isArray(value.chats)) return {chats: value.chats, allowed: {answers: value.ai === true, designs: value.designs === true}};
  } catch { /* unreadable: start again */ }
  return {chats: [], allowed: NOTHING};
}

function write(owner: string, {chats, allowed: {answers, designs}}: Stored): boolean {
  const any = answers || designs;
  const pack = (kept: readonly unknown[]) => JSON.stringify(any ? {ai: answers, designs, chats: kept} : kept);
  for (let keep = chats.length; keep > 0; keep--) {
    const value = pack(chats.slice(0, keep));
    if (value.length > MAX_STORED_CHARS) continue;
    try { localStorage.setItem(chatsKey(owner), value); return true; } catch { /* full: keep fewer */ }
  }
  try {
    if (any) localStorage.setItem(chatsKey(owner), pack([]));
    else localStorage.removeItem(chatsKey(owner));
  } catch { return false; }
  return chats.length === 0;
}

export const readChats = (owner: string): readonly unknown[] => read(owner).chats;
/** Saves the newest chats that fit. Reports false when the device refuses to store anything. */
export const writeChats = (owner: string, chats: readonly unknown[]): boolean => write(owner, {chats, allowed: read(owner).allowed});

/** What this account allowed Aries to send to the AI provider. */
export const readAiChoices = (owner: string): AiChoices => read(owner).allowed;
export function writeAiChoice(owner: string, use: AiUse, on: boolean): boolean {
  const {chats, allowed} = read(owner);
  return write(owner, {chats, allowed: {...allowed, [use]: on}});
}
