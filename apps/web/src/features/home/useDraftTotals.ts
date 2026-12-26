import {useCallback, useEffect, useState} from 'react';
import {ApiError, isInt, isObject} from '../../lib/api';
import {currencyDigits, isDraftCurrency} from '../../lib/markets';
import {personalRequest} from '../../lib/personalRecords';
import type {components, operations} from '../../schema';

type Summary = components['schemas']['PersonalSummary'];
export type Period = NonNullable<NonNullable<operations['getPersonalSummary']['parameters']['query']>['period']>;
export type TotalsState = {status: 'loading' | 'unavailable' | 'limit' | 'auth'} | {status: 'ready'; summary: Summary};

function isSummary(value: unknown): value is Summary {
  if (!isObject(value) || !Array.isArray(value.currencies) ||
      !isInt(value.personal_client_count) || value.personal_client_count < 0 || value.personal_client_count > 10000 ||
      typeof value.starts_at !== 'string' || typeof value.as_of !== 'string' ||
      !(Date.parse(value.starts_at) < Date.parse(value.as_of))) return false;
  const seen = new Set<string>();
  let count = 0;
  for (const row of value.currencies) {
    if (!isObject(row) || !isDraftCurrency(row.currency) || seen.has(row.currency) ||
        !isInt(row.complete_count) || row.complete_count < 0 ||
        !isInt(row.legacy_count) || row.legacy_count < 0 || row.complete_count + row.legacy_count === 0) return false;
    seen.add(row.currency);
    count += row.complete_count + row.legacy_count;
    if (count > 2000) return false;
    const total = row.provisional_total;
    if (row.complete_count === 0) {
      if (total !== null) return false;
    } else if (typeof total !== 'string' || !/^(0|[1-9]\d{0,15})(\.\d{1,4})?$/.test(total) ||
        (total.split('.')[1]?.length ?? 0) !== currencyDigits(row.currency)) return false;
  }
  return true;
}

/** The server's own totals of the saved drafts. An answer for another account or period is never shown. */
export function useDraftTotals(owner: string | null, period: Period): {totals: TotalsState; retry: () => void} {
  const [attempt, setAttempt] = useState(0);
  const wanted = [owner, period, attempt].join(' ');
  const [answer, setAnswer] = useState<{wanted: string; state: TotalsState} | null>(null);
  useEffect(() => {
    if (!owner) return undefined;
    const controller = new AbortController();
    const {signal} = controller;
    const settle = (state: TotalsState) => { if (!signal.aborted) setAnswer({wanted, state}); };
    void personalRequest(owner, '/api/v1/personal/summary?period=' + period, 'GET', isSummary, signal)
      .then(summary => settle({status: 'ready', summary}))
      .catch((error: unknown) => {
        const code = error instanceof ApiError ? error.status : 0;
        settle({status: code === 401 || code === 403 ? 'auth' : code === 422 ? 'limit' : 'unavailable'});
      });
    return () => controller.abort();
  }, [owner, period, wanted]);
  const retry = useCallback(() => setAttempt(n => n + 1), []);
  return {totals: answer?.wanted === wanted ? answer.state : {status: 'loading'}, retry};
}
