import {useCallback, useEffect, useState} from 'react';
import {ApiError, hasFields, isString} from '../../lib/api';
import {useDraft} from '../../lib/draft';
import {personalRequest} from '../../lib/personalRecords';

const FIRST = 'INV-0001';
/** What stands before the last run of digits, the digits, and what follows them. */
const PARTS = /^(.*[^0-9])?([0-9]{1,15})([^0-9]*)$/;

/** The number after this one, written the same way: INV-0103 is followed by INV-0104. The service counts by the same rule. */
export function numberAfter(last: string): string {
  const [found, before = '', digits = '', after = ''] = PARTS.exec(last) ?? [];
  return found === undefined ? FIRST : before + String(BigInt(digits) + 1n).padStart(digits.length, '0') + after;
}

/** The next free number of the account. It is taken only when an invoice with it is saved. */
export const readNextNumber = async (owner: string, signal: AbortSignal): Promise<string> =>
  (await personalRequest(owner, '/api/v1/personal/invoices/next-number', 'GET', (value): value is {number: string} => hasFields(value, {number: isString}), signal)).number;

/** What the service says when another invoice of the account has the number already. */
const USED = 'This invoice number is already used. Choose another one.';
export const isNumberUsed = (error: unknown): boolean => error instanceof ApiError && error.status === 409 && error.message === USED;

/**
 * The number a new invoice would get, or null while it isn't known. An account counts all its saved invoices. Without
 * one the count is kept on this device. `wanted` is false for an invoice that has its number.
 */
export function useNextNumber(owner: string | null, wanted: boolean): {next: string | null; ask: () => void} {
  const {lastNumber} = useDraft();
  const [answer, setAnswer] = useState<{owner: string; number: string} | null>(null);
  const [attempt, setAttempt] = useState(0);
  const ask = useCallback(() => setAttempt(n => n + 1), []);
  useEffect(() => {
    if (!owner || !wanted) return undefined;
    const controller = new AbortController();
    readNextNumber(owner, controller.signal).then(number => { if (!controller.signal.aborted) setAnswer({owner, number}); },
      // The field stays empty and says when the number comes. The invoice can be written all the same.
      () => { if (!controller.signal.aborted) setAnswer(null); });
    window.addEventListener('online', ask);
    // Once it's given to an invoice the number isn't the next one anymore.
    return () => { controller.abort(); window.removeEventListener('online', ask); setAnswer(null); };
  }, [owner, wanted, attempt, ask]);
  return {next: owner ? answer?.owner === owner ? answer.number : null : numberAfter(lastNumber), ask};
}
