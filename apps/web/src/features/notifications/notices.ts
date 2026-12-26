import type {components} from '../../schema';
import {isArrayOf, isInt, isObject, isString, nullable, type Guard} from '../../lib/api';
import {formatDate, formatDecimal, formatMinor, localToday} from '../../lib/format';
import {isUuid, personalRequest} from '../../lib/personalRecords';
import type {Route} from '../../lib/router';
import type {DemoWorkspace} from '../../lib/workspace';
import {summary, type FollowUp} from '../followUps/followUps';
import {invoiceName} from '../../lib/invoiceName';
import {labelOf} from '../send/reminderMessage';
import type {Ready} from '../send/ready';

export type OwedAlert = components['schemas']['OwedAlert'];
export type OwedAlerts = components['schemas']['OwedAlerts'];

export const GROUPS = ['Ready to send', 'Overdue', 'Due soon', 'Replies and follow-ups', 'On this device'] as const;
export interface Notice {
  /** Stays the same while the event is the same, so a seen notice stays seen. */
  id: string;
  group: typeof GROUPS[number];
  title: string;
  detail: string;
  amount: string | null;
  route: Route;
  /** Listed, but never announced as new. */
  quiet?: true;
}

const KINDS: ReadonlySet<unknown> = new Set<OwedAlert['kind']>(['overdue', 'due_today', 'due_soon']);
const isAlert = (v: unknown): v is OwedAlert => isObject(v) && isUuid(v.estimate_id) && KINDS.has(v.kind) && nullable(isUuid)(v.client_id) &&
  nullable(isString)(v.client_name) && nullable(isString)(v.number) && isString(v.currency) && isString(v.balance) &&
  isString(v.due_date) && /^\d{4}-\d{2}-\d{2}$/.test(v.due_date);
const isAlerts: Guard<OwedAlerts> = (v): v is OwedAlerts => isObject(v) && isArrayOf(v.alerts, isAlert) && isInt(v.more) && v.more >= 0;

export const loadAlerts = (owner: string, signal: AbortSignal) =>
  personalRequest(owner, '/api/v1/personal/receivables/alerts?today=' + localToday(), 'GET', isAlerts, signal);

const dueText = (kind: OwedAlert['kind'], day: string) =>
  kind === 'due_today' ? 'Due today' : (kind === 'overdue' ? 'Was due ' : 'Due ') + formatDate(day, 'short');
const joined = (...parts: Array<string | null>) => parts.filter(Boolean).join(' · ');

export function fromAlert(alert: OwedAlert): Notice {
  return {
    id: [alert.estimate_id, alert.kind, alert.due_date].join(':'), group: alert.kind === 'overdue' ? 'Overdue' : 'Due soon',
    title: alert.client_name ?? invoiceName(alert.number ?? 'Invoice'),
    detail: joined(alert.client_name ? alert.number : null, dueText(alert.kind, alert.due_date)),
    amount: formatDecimal(alert.currency, alert.balance),
    route: alert.client_id ? {view: 'client', id: alert.client_id} : {view: 'invoices'},
  };
}

/** A reminder whose day has come. The page draws it with its button; here it only counts as news. */
export const fromReady = ({plan, step}: Ready): Notice => ({
  id: ['ready', plan.id, step.position].join(':'), group: 'Ready to send', title: plan.client?.name ?? labelOf(plan), detail: labelOf(plan),
  amount: formatDecimal(plan.currency, plan.balance), route: plan.client ? {view: 'client', id: plan.client.id} : {view: 'invoices'},
});

/** Only what the person should act on or will be glad to know. A reminder that is on its way is not news. */
export function fromFollowUps(items: readonly FollowUp[]): Notice[] {
  return items.flatMap(item => {
    const event = item.reason ?? item.problem;
    const {text, tone} = summary(item);
    return !event || tone === 'quiet' ? [] : [{id: ['follow-up', item.id, event].join(':'), group: 'Replies and follow-ups' as const,
      title: item.client, detail: joined(item.label, text), amount: null, route: {view: 'automation'} as const}];
  });
}

const SOON_DAYS = 3, DAY = 86_400_000;
/** The sample workspace has no private records, so its notices come from its fictional invoices. */
export function fromSample({invoices, as_of}: DemoWorkspace): Notice[] {
  const today = as_of.slice(0, 10);
  return invoices.flatMap(invoice => {
    if (invoice.lifecycle !== 'issued' || invoice.outstanding_minor <= 0) return [];
    const days = Math.round((Date.parse(invoice.due_date) - Date.parse(today)) / DAY);
    if (!invoice.overdue && (days < 0 || days > SOON_DAYS)) return [];
    const kind = invoice.overdue ? 'overdue' : days === 0 ? 'due_today' : 'due_soon';
    return [{id: [invoice.id, kind, invoice.due_date].join(':'), group: invoice.overdue ? 'Overdue' as const : 'Due soon' as const,
      title: invoice.client_name, detail: joined(invoice.number, dueText(kind, invoice.due_date)),
      amount: formatMinor(invoice.currency, invoice.outstanding_minor, {cents: true}), route: {view: 'invoice', id: invoice.id} as const}];
  });
}
