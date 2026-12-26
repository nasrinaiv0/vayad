import type {Channel} from './links';
import type {NewMessage} from './plans';

export type PlanDay = NewMessage;
export type ReadyMade = 'gentle' | 'standard' | 'firm';
export const MOST_DAYS = 12;
const LONGEST_PLAN_DAYS = 730, WEEK = 7, MOST_A_WEEK = 3, DAY_MS = 86_400_000;
const addDays = (day: string, days: number) => new Date(Date.parse(day) + days * DAY_MS).toISOString().slice(0, 10);
/** As far ahead as the service plans. */
export const lastDay = (today: string) => addDays(today, LONGEST_PLAN_DAYS);

/** The same three plans as on iPhone. Days are counted from the due date. */
export const READY_MADE: ReadonlyArray<{value: ReadyMade; label: string; hint: string; days: readonly number[]}> = [
  {value: 'gentle', label: 'Gentle', hint: 'Friendly, and never before the due date.', days: [0, 7, 30]},
  {value: 'standard', label: 'Standard', hint: 'Regular reminders for about a month.', days: [-3, 0, 7, 30]},
  {value: 'firm', label: 'Firm', hint: 'The same month, with reminders closer together.', days: [-3, 0, 3, 7, 14, 30]},
];

function wordsFor(day: number, kind: ReadyMade, late: boolean): string {
  if (day < 0) return 'A quick note that this one is due soon. Let me know if you have any questions.';
  if (day === 0 && !late) return 'A friendly reminder about this one.';
  if (day === 30 && kind !== 'gentle') return 'This is my last reminder about this one. Please let me know when you can settle it.';
  return 'I’m following up on this one. If it’s already settled, just let me know.';
}
const letter = (client: string, words: string) => (client ? `Hi ${client},` : 'Hello,') + '\n\n' + words;

/** A plan nobody has to write. When the due date has passed, the days are counted from today instead. */
export function readyMade(kind: ReadyMade, {dueDate, today, client, channel}: {dueDate: string; today: string; client: string; channel: Channel}): PlanDay[] {
  const late = dueDate < today, from = late ? today : dueDate;
  return READY_MADE.find(({value}) => value === kind)!.days.map(day => ({send_on: addDays(from, day), channel, words: letter(client, wordsFor(day, kind, late))}))
    .filter(({send_on}) => send_on >= today);
}

/** One more message, a week after the last one. */
export const oneMore = (days: readonly PlanDay[], {today, client, channel}: {today: string; client: string; channel: Channel}): PlanDay => {
  const last = days.at(-1);
  return {send_on: last ? addDays(last.send_on, WEEK) : today, channel: last?.channel ?? channel, words: letter(client, wordsFor(1, 'gentle', false))};
};
export const inOrder = (days: readonly PlanDay[]) => [...days].sort((a, b) => a.send_on.localeCompare(b.send_on));

/** What has to change before the plan can start, or nothing. The service checks the days again. */
export function planProblem(days: readonly PlanDay[], today: string): string {
  const dates = inOrder(days).map(({send_on}) => send_on);
  if (!dates.length) return 'Add a reminder first.';
  if (days.some(({words}) => !words.trim())) return 'Write something in every reminder.';
  if (dates.some(date => !/^\d{4}-\d{2}-\d{2}$/.test(date) || date < today)) return 'Choose days from today on.';
  if (dates.some(date => date > lastDay(today))) return 'Choose days within two years.';
  if (new Set(dates).size !== dates.length) return 'Send one message a day at most.';
  if (dates.some((date, i) => (dates[i + MOST_A_WEEK] ?? '9999') < addDays(date, WEEK))) return 'Send three messages a week at most.';
  return '';
}

/** How far a day is from the due date, in words. */
export function fromDue(day: string, dueDate: string): string {
  const days = Math.round((Date.parse(day) - Date.parse(dueDate)) / DAY_MS);
  if (days === 0) return 'On the due date';
  if (days === -1) return 'The day before the due date';
  if (days === 1) return 'The day after the due date';
  return days < 0 ? `${-days} days before the due date` : `${days} days after the due date`;
}
