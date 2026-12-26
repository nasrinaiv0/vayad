import {useCallback, useEffect, useState} from 'react';
import {ApiError, hasFields, isString} from '../../lib/api';
import {useDraft} from '../../lib/draft';
import {personalRequest} from '../../lib/personalRecords';
import {nextFree, numberAfter} from './numberRule';

/** The next free number of the account. It is taken only when an invoice with it is saved. */
export const readNextNumber = async (owner: string, signal: AbortSignal): Promise<string> =>
  (await personalRequest(owner, '/api/v1/personal/invoices/next-number', 'GET', (value): value is {number: string} => hasFields(value, {number: isString}), signal)).number;

/** What the service says when another invoice of the account has the number already. */
const USED = 'This invoice number is already used. Choose another one.';
export const isNumberUsed = (error: unknown): boolean => error instanceof ApiError && error.message === USED;

/**
 * The number a new invoice would get, or null while it isn't known. An account counts all its saved invoices. What
 * went out unsaved, and everything without an account that counts, is counted on this device. `wanted` is false for an invoice that has its number.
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
  return {next: owner ? answer?.owner === owner ? nextFree(answer.number, lastNumber) : null : numberAfter(lastNumber), ask};
}
