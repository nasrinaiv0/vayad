import {useCallback, useEffect, useReducer} from 'react';
import {chatsKey, readAiChoices, writeAiChoice, type AiUse} from '../../lib/chatStore';
import {useDeviceRecords} from '../../lib/deviceRecords';

/** The choice of the account that is open, so every part that asks sees a change at once. */
let known: {owner: string; allowed: ReturnType<typeof readAiChoices>} | null = null;
const readers = new Set<() => void>();

function choiceOf(owner: string | null, use: AiUse): boolean {
  if (!owner) known = null;
  else if (known?.owner !== owner) known = {owner, allowed: readAiChoices(owner)};
  return known?.allowed[use] ?? false;
}

/**
 * Whether this account allowed Aries to send the words of its chats, or the looks for its designs, to the AI
 * provider. Each is asked once per account on this device, kept with its chats, and gone after signing out or
 * clearing them. Turning one off works at once.
 */
export function useAiConsent(owner: string | null, use: AiUse = 'answers'): readonly [boolean, (allowed: boolean) => void] {
  const {assertCurrent} = useDeviceRecords();
  const [, refresh] = useReducer((count: number) => count + 1, 0);
  const allowed = choiceOf(owner, use);

  useEffect(() => {
    // Another tab may have changed or cleared the record.
    const onStorage = ({key}: StorageEvent) => {
      if (key !== null && (!owner || key !== chatsKey(owner))) return;
      known = null;
      readers.forEach(reader => reader());
    };
    readers.add(refresh);
    window.addEventListener('storage', onStorage);
    return () => { readers.delete(refresh); window.removeEventListener('storage', onStorage); };
  }, [owner]);

  const choose = useCallback((next: boolean) => {
    if (!owner) return;
    known = {owner, allowed: {...(known?.owner === owner ? known.allowed : readAiChoices(owner)), [use]: next}};
    // Without storage, or after this device's records were cleared, the choice lasts for this visit only.
    try { assertCurrent(); writeAiChoice(owner, use, next); } catch { /* kept in memory */ }
    readers.forEach(reader => reader());
  }, [owner, use, assertCurrent]);
  return [allowed, choose];
}
