import {useCallback, useEffect, useState} from 'react';
import {ApiError, isInt, isObject, isString, type Guard} from '../../lib/api';
import {localToday} from '../../lib/format';
import {currencyDigits, isDraftCurrency} from '../../lib/markets';
import {personalRequest} from '../../lib/personalRecords';
import type {components, operations} from '../../schema';

type Summary = components['schemas']['PersonalSummary'];
export type Owed = components['schemas']['OwedMoney'];
export type Period = NonNullable<NonNullable<operations['getPersonalSummary']['parameters']['query']>['period']>;
export type Read<T> = {status: 'loading' | 'unavailable' | 'limit' | 'auth'} | {status: 'ready'; data: T};

const isCount = (value: unknown): value is number => isInt(value) && value >= 0;
const isMoney = (value: unknown, currency: string) => isString(value) && /^(0|[1-9]\d{0,15})(\.\d{1,4})?$/.test(value) &&
  (value.split('.')[1]?.length ?? 0) === currencyDigits(currency);

const isSummary: Guard<Summary> = (value): value is Summary => {
  if (!isObject(value) || !Array.isArray(value.currencies) || !isCount(value.personal_client_count) || value.personal_client_count > 10000 ||
      typeof value.starts_at !== 'string' || typeof value.as_of !== 'string' ||
      !(Date.parse(value.starts_at) < Date.parse(value.as_of))) return false;
  const seen = new Set<string>();
  let count = 0;
  for (const row of value.currencies) {
    if (!isObject(row) || !isDraftCurrency(row.currency) || seen.has(row.currency) || !isCount(row.complete_count) || !isCount(row.legacy_count) ||
        row.complete_count + row.legacy_count === 0) return false;
    seen.add(row.currency);
    count += row.complete_count + row.legacy_count;
    if (count > 2000) return false;
    if (row.complete_count === 0 ? row.provisional_total !== null : !isMoney(row.provisional_total, row.currency)) return false;
  }
  return true;
};

const isOwed = (row: unknown): row is Owed => isObject(row) && isDraftCurrency(row.currency) && isMoney(row.due, row.currency) && isMoney(row.overdue, row.currency) &&
  isCount(row.due_count) && isCount(row.overdue_count);
const isReceivables: Guard<{money: Owed[]}> = (value): value is {money: Owed[]} => isObject(value) && Array.isArray(value.money) && value.money.every(isOwed) &&
  new Set(value.money.map(row => row.currency)).size === value.money.length;

/** One answer of the service. An answer for another account, period or attempt is never shown. */
function useRead<T>(owner: string | null, path: string, guard: Guard<T>): {read: Read<T>; retry: () => void} {
  const [attempt, setAttempt] = useState(0);
  const wanted = [owner, path, attempt].join(' ');
  const [answer, setAnswer] = useState<{wanted: string; read: Read<T>} | null>(null);
  useEffect(() => {
    if (!owner) return undefined;
    const controller = new AbortController();
    const {signal} = controller;
    const settle = (read: Read<T>) => { if (!signal.aborted) setAnswer({wanted, read}); };
    void personalRequest(owner, path, 'GET', guard, signal)
      .then(data => settle({status: 'ready', data}))
      .catch((error: unknown) => {
        const code = error instanceof ApiError ? error.status : 0;
        settle({status: code === 401 || code === 403 ? 'auth' : code === 422 ? 'limit' : 'unavailable'});
      });
    return () => controller.abort();
  }, [owner, path, guard, wanted]);
  const retry = useCallback(() => setAttempt(n => n + 1), []);
  return {read: answer?.wanted === wanted ? answer.read : {status: 'loading'}, retry};
}

/** What clients still owe today, and what was invoiced in a period. The service adds up both. */
export function useMoney(owner: string | null, period: Period) {
  const owed = useRead(owner, '/api/v1/personal/receivables?today=' + localToday(), isReceivables);
  const invoiced = useRead(owner, '/api/v1/personal/summary?period=' + period, isSummary);
  return {owed: owed.read, invoiced: invoiced.read, retry: () => {
    if (owed.read.status !== 'ready') owed.retry();
    if (invoiced.read.status !== 'ready') invoiced.retry();
  }};
}
export type Money = ReturnType<typeof useMoney>;
