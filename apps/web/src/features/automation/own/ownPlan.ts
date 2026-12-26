import {addDays} from '../../../lib/draft';
import {wayToSend, type Missing} from '../../send/links';
import {lastDay, planProblem, readyMade} from '../../send/planDays';
import type {MessagePlan, NewMessage} from '../../send/plans';
import type {ClientCard} from '../../clients/contacts';
import type {Channel} from '../channels';
import type {Plan} from '../planModel';
import type {ListedInvoice} from './openInvoices';

/** What fits in one step. The service keeps 500 characters, and the greeting with a long name needs its part of them. */
export const LONGEST_STEP = 360;
const withoutGreeting = (words: string) => words.slice(words.indexOf('\n\n') + 2);

/** A step without words of its own says the same as "Plan reminders" on a client's page. */
const LONG_AGO = '2000-01-01', DUE = '2000-06-01';
function ready(kind: 'standard' | 'gentle', day: number): string {
  const days = readyMade(kind, {dueDate: DUE, today: LONG_AGO, client: '', channel: 'email'});
  return withoutGreeting(days.find(({send_on}) => send_on === addDays(DUE, day))?.words ?? '');
}
const WORDS = {early: ready('standard', -3), due: ready('standard', 0), late: ready('gentle', 7), last: ready('standard', 30)};
export function usualWords(day: number): string {
  if (day < 0) return WORDS.early;
  if (day === 0) return WORDS.due;
  return day >= 30 ? WORDS.last : WORDS.late;
}

export interface Reminder {key: number; day: number; app: Channel; words: string}
/** The reminders of the map in order: how far from the due date, with which app, and what they say. */
export const remindersOf = ({rule, keys, words}: Plan): Reminder[] => rule.steps.map(({schedule, channel}, i) =>
  ({key: keys[i]!, day: schedule.offset_days, app: channel ?? 'email', words: words?.[keys[i]!] ?? usualWords(schedule.offset_days)}));
export const greeting = (client: string) => client.trim() ? `Hi ${client.trim()},` : 'Hello,';

/** Why an invoice can't start now, or everything the service needs to start it. */
export type Offer = {invoice: ListedInvoice; client: ClientCard | null} & (
  | {status: 'ready'; steps: NewMessage[]; passed: number}
  | {status: 'started'} | {status: 'opted_out'} | {status: 'unknown'} | {status: 'passed'} | {status: 'far'}
  | {status: 'missing'; way: Missing; app: Channel}
);

const NOTHING = {text: '', short: '', subject: ''};
/** What this client still needs before one of the apps can open their chat. A phone has every app, so it decides. */
function missingWay(apps: readonly Channel[], client: ClientCard): {way: Missing; app: Channel} | undefined {
  for (const app of apps) {
    const way = wayToSend(app, client, NOTHING, 'android');
    if ('missing' in way) return {way: way.missing, app};
  }
  return undefined;
}

export function stepsFor(reminders: readonly Reminder[], {due_date, client_name}: Pick<ListedInvoice, 'due_date' | 'client_name'>, today: string): NewMessage[] {
  return reminders.map(({day, app, words}) => ({send_on: addDays(due_date, day), channel: app, words: greeting(client_name) + '\n\n' + words.trim()}))
    .filter(({send_on}) => send_on >= today && send_on <= lastDay(today));
}

/** One unpaid invoice against the map. The service checks the same rules again. */
export function offerFor(invoice: ListedInvoice, client: ClientCard | null, reminders: readonly Reminder[], plans: readonly MessagePlan[], today: string): Offer {
  const about = {invoice, client};
  if (plans.some(plan => plan.estimate_id === invoice.root_id && plan.state !== 'finished')) return {...about, status: 'started'};
  if (!client) return {...about, status: 'unknown'};
  if (client.opted_out) return {...about, status: 'opted_out'};
  const steps = stepsFor(reminders, invoice, today);
  if (!steps.length) return {...about, status: addDays(invoice.due_date, reminders.at(-1)?.day ?? 0) < today ? 'passed' : 'far'};
  const missing = missingWay(steps.map(({channel}) => channel), client);
  if (missing) return {...about, status: 'missing', ...missing};
  return {...about, status: 'ready', steps, passed: reminders.filter(({day}) => addDays(invoice.due_date, day) < today).length};
}

/** What has to change on the map before any invoice can start, or nothing. */
export const mapProblem = (reminders: readonly Reminder[]): string =>
  planProblem(stepsFor(reminders, {due_date: DUE, client_name: ''}, LONG_AGO), LONG_AGO);
