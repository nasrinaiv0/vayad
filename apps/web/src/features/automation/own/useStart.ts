import {useCallback, useEffect, useRef, useState} from 'react';
import {ApiError} from '../../../lib/api';
import {startPlan} from '../../send/plans';
import {usePlans} from '../../send/usePlans';
import {openInvoicesFor, type OpenInvoice, type Wanted} from './openInvoices';
import type {Offer} from './ownPlan';

export type ReadyOffer = Extract<Offer, {status: 'ready'}>;
export interface Failure {offer: ReadyOffer; reason: string}
export type Work = {at: 'choose'} | {at: 'starting'; done: number; total: number; shown: readonly Offer[]} | {at: 'done'; started: readonly ReadyOffer[]; failed: readonly Failure[]};
type Found = {status: 'loading' | 'error'} | {status: 'ready'; rows: readonly OpenInvoice[]};
const LONGEST_MS = 20_000;

/** The unpaid invoices that were asked for, with a way to look again after something was added. */
export function useOpenInvoices(owner: string, wanted: Wanted) {
  const [found, setFound] = useState<Found>({status: 'loading'});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    openInvoicesFor(owner, wanted, AbortSignal.any([controller.signal, AbortSignal.timeout(LONGEST_MS)]))
      .then((rows): Found => ({status: 'ready', rows}), (): Found => ({status: 'error'}))
      .then(next => { if (!controller.signal.aborted) setFound(old => next.status === 'error' && old.status === 'ready' ? old : next); });
    return () => controller.abort();
  }, [owner, wanted, attempt]);
  const again = useCallback(() => { setFound(old => old.status === 'ready' ? old : {status: 'loading'}); setAttempt(n => n + 1); }, []);
  return {found, again};
}

/** An answer about this one invoice. Anything else would go wrong for the next invoice too. */
const isAnswer = (error: unknown): error is ApiError => error instanceof ApiError && [404, 409, 422].includes(error.status);
const NO_ANSWER = 'Vayad couldn’t be reached.';

/** Starts one plan after the other. What has started stays started, also when a later one fails. */
export function useStart(owner: string) {
  const {change, reload} = usePlans(owner);
  const [work, setWork] = useState<Work>({at: 'choose'});
  /** One ID for each invoice and its days, made before the first request. A repeat then can't make a second plan. */
  const ids = useRef(new Map<string, string>());
  const idOf = ({invoice, steps}: ReadyOffer) => {
    const what = JSON.stringify([invoice.root_id, steps]), known = ids.current.get(what) ?? crypto.randomUUID();
    ids.current.set(what, known);
    return known;
  };

  /** `shown` is the list on screen. It stays as it is until everything has an answer. */
  async function start(offers: readonly ReadyOffer[], shown: readonly Offer[], before: readonly ReadyOffer[] = []) {
    const started: ReadyOffer[] = [];
    let failed: Failure[] = [];
    const time_zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    for (const [i, offer] of offers.entries()) {
      setWork({at: 'starting', done: i, total: offers.length, shown});
      const plan = {id: idOf(offer), estimate_id: offer.invoice.root_id, time_zone, steps: offer.steps, ...(offer.replaces ? {replaces: offer.replaces} : {})};
      try {
        await change((account, signal) => startPlan(account, plan, signal));
        started.push(offer);
      } catch (error) {
        if (isAnswer(error)) { failed.push({offer, reason: error.message + '.'}); continue; }
        failed = [...failed, ...offers.slice(i).map(left => ({offer: left, reason: NO_ANSWER}))];
        break;
      }
    }
    // The answer may have been lost after the service had saved the plan. Then the list knows it.
    const plans = failed.length ? await reload().catch(() => []) : [];
    const known = new Set(plans.map(({id}) => id)), saved = failed.filter(({offer}) => known.has(idOf(offer))).map(({offer}) => offer);
    setWork({at: 'done', started: [...before, ...started, ...saved], failed: failed.filter(({offer}) => !known.has(idOf(offer)))});
  }
  return {work, start, back: () => setWork({at: 'choose'})};
}
