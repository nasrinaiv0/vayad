import {printedDay, printedTotal} from '../design/printed';
import {methodsText, type PaymentMethod} from '../design/scan';

export interface Reminder {
  words: string;
  business: string;
  /** The estimate's number, or "Estimate". */
  label: string;
  currency: string;
  balance: string;
  dueDate: string;
  payments: readonly PaymentMethod[];
}

/** Viber cuts anything longer, without saying so. */
export const VIBER_LIMIT = 200;
const joined = (parts: readonly string[]) => parts.map(part => part.trim()).filter(Boolean).join('\n\n');
const facts = ({currency, balance, dueDate}: Reminder, label: string) => `${label}: ${printedTotal(currency, balance)}, due ${printedDay(dueDate)}`;

/** Never cuts through a letter that takes two places. */
function cut(text: string, limit: number): string {
  if (text.length <= limit) return text;
  let kept = '';
  for (const letter of text) {
    if (kept.length + letter.length >= limit) break;
    kept += letter;
  }
  return kept.trimEnd() + '…';
}

/** What the client reads: the person's words, then the facts as they are today. */
export function reminderText(reminder: Reminder): string {
  return joined([reminder.words, facts(reminder, reminder.label), methodsText(reminder.payments), reminder.business]);
}

/** The same reminder where only a few words fit. The amount and the date always stay. */
export function shortReminder(reminder: Reminder, limit = VIBER_LIMIT): string {
  const end = joined([facts(reminder, cut(reminder.label, 40)), cut(reminder.business, 40)]);
  return joined([cut(reminder.words.trim(), limit - end.length - 2), end]);
}

/** The part that Vayad adds and the person can't change, on its own. */
export const factsText = (reminder: Omit<Reminder, 'words'>): string => reminderText({...reminder, words: ''});
export const shortFacts = (reminder: Omit<Reminder, 'words'>): string => shortReminder({...reminder, words: ''});
