import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {useDeviceRecords} from '../../lib/deviceRecords';
import {useDraft} from '../../lib/draft';
import {localToday} from '../../lib/format';
import {usePreferences} from '../../lib/preferences';
import {readSeen, writeSeen} from '../../lib/seenNotices';
import type {DemoWorkspace} from '../../lib/workspace';
import {useFollowUps} from '../followUps/followUps';
import {readyMessages, type Ready} from '../send/ready';
import {usePlans} from '../send/usePlans';
import {fromAlert, fromFollowUps, fromReady, fromSample, loadAlerts, type Notice, type OwedAlerts} from './notices';

/** Coming back to the page asks again, but not more often than this. */
const FRESH_MS = 5 * 60_000;

type Owed = {status: 'loading' | 'error'} | {status: 'ready'; data: OwedAlerts};

function useOwed(owner: string | null) {
  const [answer, setAnswer] = useState<{owner: string; owed: Owed} | null>(null);
  const [attempt, setAttempt] = useState(0);
  const asked = useRef(0);
  const reload = useCallback(() => setAttempt(n => n + 1), []);
  useEffect(() => {
    if (!owner) return undefined;
    const controller = new AbortController();
    asked.current = Date.now();
    loadAlerts(owner, controller.signal)
      .then(data => { if (!controller.signal.aborted) setAnswer({owner, owed: {status: 'ready', data}}); })
      // An older list is still true enough to show. Only a first check that fails is an error.
      .catch(() => { if (!controller.signal.aborted) setAnswer(now => now?.owner === owner && now.owed.status === 'ready' ? now : {owner, owed: {status: 'error'}}); });
    return () => controller.abort();
  }, [owner, attempt]);
  useEffect(() => {
    if (!owner) return undefined;
    const look = () => { if (!document.hidden && Date.now() - asked.current > FRESH_MS) reload(); };
    document.addEventListener('visibilitychange', look);
    return () => document.removeEventListener('visibilitychange', look);
  }, [owner, reload]);
  const owed: Owed = answer?.owner === owner ? answer.owed : {status: 'loading'};
  return {owed: owner ? owed : null, reload};
}

export interface Notices {
  status: 'off' | 'loading' | 'error' | 'ready';
  items: readonly Notice[];
  /** The reminders to send today, and whose they are. Their notices are in `items` as well. */
  ready: {owner: string; messages: readonly Ready[]} | null;
  /** The reminders couldn't be checked. */
  unchecked: boolean;
  /** Alerts beyond the ones the server lists. */
  more: number;
  seen: ReadonlySet<string>;
  /** How many the account hasn't looked at yet. */
  news: number;
  /** What to look at today in a few words, or that there is nothing. Empty unless Vayad has really looked. */
  today: string;
  markSeen: () => void;
  reload: () => void;
}

/** Everything behind the bell. It asks the server only about features this account really has. */
export function useNotices({device, owner, followUps, sample}: {
  /** Whose device records these are. */
  device: string;
  /** The signed-in subscriber, or null when the server has nothing for this account. */
  owner: string | null;
  followUps: boolean;
  sample: DemoWorkspace | null;
}): Notices {
  const [{inAppAlerts: on, overdueAlerts, paymentReminders}] = usePreferences();
  const {draft, dirty} = useDraft();
  const {assertCurrent} = useDeviceRecords();
  const {owed, reload: reloadOwed} = useOwed(on ? owner : null);
  const {state: replies, reload: reloadReplies} = useFollowUps(on && followUps ? owner : null);
  const {plans, reload: reloadPlans} = usePlans(on ? owner : null);
  const messages = useMemo(() => plans.status === 'ready' ? readyMessages(plans.plans, localToday()) : [], [plans]);
  const [marks, setMarks] = useState(() => ({device, seen: readSeen(device)}));
  // Another account on this device: its own marks, before anything is drawn with the old ones.
  if (marks.device !== device) setMarks({device, seen: readSeen(device)});
  const {seen} = marks;

  const items = useMemo((): Notice[] => {
    if (!on) return [];
    const money = sample ? fromSample(sample) : owed?.status === 'ready' ? owed.data.alerts.map(fromAlert) : [];
    return [
      ...messages.map(fromReady),
      ...money.filter(notice => notice.group === 'Overdue' ? overdueAlerts : paymentReminders),
      ...(replies.status === 'ready' ? fromFollowUps(replies.data.items) : []),
      ...(dirty ? [{id: 'draft', group: 'On this device', title: 'Continue your invoice', detail: draft.clientName || 'No client yet', amount: null, route: {view: 'invoice-editor'}, quiet: true} satisfies Notice] : []),
    ];
  }, [on, sample, owed, messages, replies, dirty, draft.clientName, overdueAlerts, paymentReminders]);

  const markSeen = useCallback(() => {
    const added = items.filter(notice => !notice.quiet && !seen.has(notice.id));
    if (!added.length) return;
    const next = new Set([...seen, ...added.map(notice => notice.id)]);
    setMarks({device, seen: next});
    // Another tab may have signed this account out: then nothing is written back.
    try { assertCurrent(); } catch { return; }
    writeSeen(device, next);
  }, [items, seen, device, assertCurrent]);

  const looked = on && (sample !== null || owed?.status === 'ready'), beyond = owed?.status === 'ready' && owed.data.more > 0 ? '+' : '';
  const count = (group: Notice['group']) => items.filter(notice => notice.group === group).length;
  const late = count('Overdue'), toSend = messages.length, soon = count('Due soon');
  // A switch of the bell that is off hides payments, and reminders may still be on their way. Then nothing is said about there being none.
  const clear = overdueAlerts && paymentReminders && (plans.status === 'ready' || plans.status === 'off') ? 'All caught up' : '';
  return {
    today: !looked ? '' : late ? `${late}${beyond} overdue` : toSend ? `${toSend} ready to send` : soon ? `${soon}${beyond} due soon` : clear,
    status: !on ? 'off' : owed?.status ?? 'ready',
    items, seen, markSeen,
    ready: owner ? {owner, messages} : null, unchecked: plans.status === 'error',
    more: on && owed?.status === 'ready' ? owed.data.more : 0,
    news: items.filter(notice => !notice.quiet && !seen.has(notice.id)).length,
    reload: useCallback(() => { reloadOwed(); reloadReplies(); reloadPlans().catch(() => { /* `unchecked` says so */ }); }, [reloadOwed, reloadReplies, reloadPlans]),
  };
}
