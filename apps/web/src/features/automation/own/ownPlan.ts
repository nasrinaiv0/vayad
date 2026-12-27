import {addDays} from '../../../lib/draft';
import {wayToSend, type Missing} from '../../send/links';
import {lastDay, planProblem, readyMade} from '../../send/planDays';
import type {MessagePlan, NewMessage} from '../../send/plans';
import type {ClientCard} from '../../clients/contacts';
import type {Channel} from '../channels';
import type {Plan} from '../planModel';
import type {ListedInvoice} from './openInvoices';
import {isActive} from './ownState';

/** What fits in one step. The service keeps 500 characters, and the greeting with a long name needs its part of them. */
export const LONGEST_STEP = 360;
const withoutGreeting = (words: string) => words.slice(words.indexOf('\n\n') + 2);

/** A step without words of its own says the same as "Start reminders" on a client's page. */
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

/** What a row shows of an invoice. A running plan knows as much. */
export type OfferInvoice = Pick<ListedInvoice, 'root_id' | 'number' | 'client_name' | 'currency' | 'balance' | 'due_date'>;
/** Why an invoice can't start now, or everything the service needs to start it. `replaces` is the plan it takes over. */
export type Offer = {invoice: OfferInvoice; client: ClientCard | null} & (
  | {status: 'ready'; steps: NewMessage[]; passed: number; replaces?: string}
  | {status: 'started'} | {status: 'opted_out'} | {status: 'nameless'} | {status: 'unknown'} | {status: 'passed'} | {status: 'far'}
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

/** Every reminder on its date for this invoice, also the dates that have passed. */
const datedFor = (reminders: readonly Reminder[], {due_date, client_name}: Pick<OfferInvoice, 'due_date' | 'client_name'>): NewMessage[] =>
  reminders.map(({day, app, words}) => ({send_on: addDays(due_date, day), channel: app, words: greeting(client_name) + '\n\n' + words.trim()}));
const stillAhead = (steps: readonly NewMessage[], today: string) => steps.filter(({send_on}) => send_on >= today && send_on <= lastDay(today));

/** One unpaid invoice against the map. The message greets the client as the client list does. The service checks the same rules again. */
export function offerFor(invoice: OfferInvoice, client: ClientCard | null, reminders: readonly Reminder[], plans: readonly MessagePlan[], today: string): Offer {
  const dated = datedFor(reminders, {...invoice, client_name: client?.name ?? invoice.client_name});
  // Their reminders sleep, so they aren't on.
  if (client?.opted_out) return {invoice, client, status: 'opted_out'};
  if (plans.some(plan => plan.estimate_id === invoice.root_id && plan.state !== 'finished')) return {invoice, client, status: 'started'};
  return offerOf(invoice, client, stillAhead(dated, today), dated, today);
}

function offerOf(invoice: OfferInvoice, client: ClientCard | null, steps: NewMessage[], dated: readonly NewMessage[], today: string): Offer {
  const about = {invoice, client};
  if (!client) return {...about, status: invoice.client_name.trim() ? 'unknown' : 'nameless'};
  if (client.opted_out) return {...about, status: 'opted_out'};
  if (!steps.length) return {...about, status: (dated.at(-1)?.send_on ?? '') < today ? 'passed' : 'far'};
  const missing = missingWay(steps.map(({channel}) => channel), client);
  if (missing) return {...about, status: 'missing', ...missing};
  return {...about, status: 'ready', steps, passed: dated.filter(({send_on}) => send_on < today).length};
}

const sameSteps = (a: readonly NewMessage[], b: readonly NewMessage[]) => {
  const plain = (steps: readonly NewMessage[]) => JSON.stringify(steps.map(({send_on, channel, words}) => [send_on, channel, words]));
  return plain(a) === plain(b);
};
/**
 * What the map would change on the reminders that are running. A day after the last message they sent is the first
 * one that counts, so a client never gets the same message twice. What is ready now stays ready, with the new words.
 */
export function changesFor(reminders: readonly Reminder[], plans: readonly MessagePlan[], today: string): Offer[] {
  return plans.filter(isActive).flatMap(plan => {
    const invoice: OfferInvoice = {root_id: plan.estimate_id, number: plan.number, client_name: plan.client?.name ?? '', currency: plan.currency, balance: plan.balance, due_date: plan.due_date};
    const waiting = plan.steps.filter(({status}) => status === 'planned'), open = waiting.filter(({send_on}) => send_on <= today).at(-1);
    const settled = plan.steps.filter(({status}) => status !== 'planned').at(-1)?.send_on ?? '';
    const dated = datedFor(reminders, invoice).filter(({send_on}) => send_on > settled), late = open && dated.filter(({send_on}) => send_on < today).at(-1);
    const ahead = stillAhead(dated, today), withLate = (steps: readonly NewMessage[], late: NewMessage | undefined) =>
      late && steps[0]?.send_on !== today ? [{...late, send_on: today}, ...steps] : [...steps];
    const steps = withLate(ahead, late);
    if (sameSteps(steps, withLate(waiting.filter(({send_on}) => send_on >= today), open))) return [];
    const offer = offerOf(invoice, plan.client, steps, dated, today);
    return [offer.status === 'ready' ? {...offer, passed: 0, replaces: plan.id} : offer];
  });
}

/** What has to change on the map before any invoice can start, or nothing. */
export const mapProblem = (reminders: readonly Reminder[]): string =>
  planProblem(datedFor(reminders, {due_date: DUE, client_name: ''}), LONG_AGO);
