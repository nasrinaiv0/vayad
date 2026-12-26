import {useCallback, useEffect, useSyncExternalStore} from 'react';
import {UNDO_MS} from '../../components/ui/Toast';
import {loadPlans, type MessagePlan} from './plans';

/** Coming back to a page asks again, but not more often than this. */
const FRESH_MS = 60_000, LONGEST_MS = 10_000;

export type Plans = {status: 'off' | 'loading' | 'error'} | {status: 'ready'; plans: readonly MessagePlan[]};
/** `plans` is what the service said. `shown` leaves out the reminders the person just put away. */
interface Shared {owner: string; plans: Plans; shown: Plans; asked: number; change: number}
const OFF: Plans = {status: 'off'}, LOADING: Plans = {status: 'loading'};

/** One answer for Home, the bell and the client pages, so a reminder that was sent disappears from all of them at once. */
let shared: Shared | null = null;
const watching = new Set<() => void>();
const tell = (next: Omit<Shared, 'shown'>) => { shared = {...next, shown: withoutAway(next.owner, next.plans)}; watching.forEach(look => look()); };
const isFor = (owner: string) => shared?.owner === owner ? shared : null;

/** A reminder that was skipped or marked as sent. The service can't take that back, so it hears of it when Undo is gone. */
interface Away {owner: string; plan: string; position: number; sent: boolean; at: string; send: () => Promise<void>; timer: number; sending: boolean}
let away: readonly Away[] = [];
function withoutAway(owner: string, plans: Plans): Plans {
  if (plans.status !== 'ready') return plans;
  const gone = (plan: string) => away.find(one => one.owner === owner && one.plan === plan);
  return {status: 'ready', plans: plans.plans.map(plan => {
    const one = gone(plan.id);
    return !one ? plan : {...plan, ready: null, steps: plan.steps.map(step => step.position !== one.position ? step
      : {...step, status: one.sent ? 'sent' as const : 'skipped' as const, settled_at: one.at})};
  })};
}
const keepAway = (next: readonly Away[]) => { away = next; if (shared) tell(shared); };
function finish(one: Away) {
  if (one.sending) return;
  one.sending = true;
  window.clearTimeout(one.timer);
  void one.send().finally(() => keepAway(away.filter(other => other !== one)));
}
// Someone who leaves can't undo anymore, and what they said still has to count.
document.addEventListener('visibilitychange', () => { if (document.hidden) away.forEach(finish); });

/** Takes a reminder off every list at once. `send` tells the service later. The answer takes it back, and is false when that is too late. */
export function putAway(owner: string, plan: string, position: number, sent: boolean, send: () => Promise<void>): () => boolean {
  const one: Away = {owner, plan, position, sent, at: new Date().toISOString(), send, timer: 0, sending: false};
  one.timer = window.setTimeout(() => finish(one), UNDO_MS + 500);
  keepAway([...away, one]);
  return () => {
    if (one.sending) return false;
    window.clearTimeout(one.timer);
    keepAway(away.filter(other => other !== one));
    return true;
  };
}

/** Reads the plans again. An answer that a change has overtaken is not used. */
async function refresh(owner: string): Promise<readonly MessagePlan[]> {
  const before = isFor(owner), change = before?.change ?? 0;
  tell({owner, plans: before?.plans.status === 'ready' ? before.plans : LOADING, asked: Date.now(), change});
  const latest = () => { const now = isFor(owner); return now?.change === change ? now : null; };
  try {
    const plans = await loadPlans(owner, AbortSignal.timeout(LONGEST_MS)), now = latest();
    if (now) tell({...now, plans: {status: 'ready', plans}});
    return plans;
  } catch (error) {
    const now = latest();
    // An older list is still true enough to show. Only a first try that fails is an error.
    if (now && now.plans.status !== 'ready') tell({...now, plans: {status: 'error'}});
    throw error;
  }
}
const look = (owner: string) => { if (!isFor(owner) || Date.now() - (isFor(owner)?.asked ?? 0) > FRESH_MS) refresh(owner).catch(() => { /* the list says so */ }); };

/** The reminders someone sends themselves. `owner` is null when the server has none for this account. */
export function usePlans(owner: string | null) {
  const watch = useCallback((onChange: () => void) => {
    if (!owner) return () => undefined;
    watching.add(onChange);
    // Nothing about an account stays in memory once nobody looks at it.
    return () => { watching.delete(onChange); if (!watching.size) shared = null; };
  }, [owner]);
  const plans = useSyncExternalStore(watch, () => owner ? isFor(owner)?.shown ?? LOADING : OFF);
  useEffect(() => {
    if (!owner) return undefined;
    look(owner);
    const again = () => { if (!document.hidden) look(owner); };
    document.addEventListener('visibilitychange', again);
    return () => document.removeEventListener('visibilitychange', again);
  }, [owner]);
  /** Sends a change. The service answers with the whole list as it is now. */
  const change = useCallback(async (send: (owner: string, signal: AbortSignal) => Promise<MessagePlan[]>) => {
    if (!owner) throw new Error('No account');
    const plans = await send(owner, AbortSignal.timeout(LONGEST_MS));
    tell({owner, plans: {status: 'ready', plans}, asked: Date.now(), change: (isFor(owner)?.change ?? 0) + 1});
  }, [owner]);
  const reload = useCallback(async () => owner ? refresh(owner) : [], [owner]);
  return {plans, change, reload};
}
