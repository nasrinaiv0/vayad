import {isDraftCurrency} from '../../lib/markets';
import {PAYMENT_TERMS} from '../../lib/preferences';

/* What the money, the due date and the numbers in one sentence say. The iPhone app reads them the same way
   (Core/SentenceNumbers.swift and InvoiceIdea.swift). contracts/messages/requests.json holds the cases both must pass. */

/** Stands for any currency sign or code once it has been read. */
export const MONEY = '¤';
export const UNITS = 'hours?|hrs?|h|days?|weeks?|months?|pcs?|pieces?|items?|units?|sessions?|pages?';
/** A whole number, or nothing. 1500,50 and 1.500,50 have cents. "1.500" is 1500 in one place and 1.50 in another, and "1500,20 pages"
    can be two numbers, so those are not guessed. A number never starts or stops inside a longer one: the end of 28,376,169 or of 7307,2
    or of 55 861 or of 64’169 is no price. */
const COMMAS = String.raw`\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?`, DOTS = String.raw`\d{1,3}(?:\.\d{3})+,\d{1,2}|\d{1,3}(?:\.\d{3}){2,}`;
export const NUMBER = String.raw`(?<!\d[.,\s'’]?)(?!\d+,\d{1,2}\s*(?:${UNITS})\b)(${COMMAS}|${DOTS}|\d+(?:\.\d{1,2}|,\d{1,2})?)(?![\d.,]*\d|[\s'’]\d{3}\b|\s?%|k\b)`;
/** The number as the service reads it: a comma before one or two last digits, and dots between thousands, belong to 1.500,50. */
export const plain = (number: string) => /,\d{1,2}$|\..*\./.test(number) ? number.replace(/\./g, '').replace(',', '.') : number.replace(/,/g, '');

const ONE_MEANING: ReadonlyMap<string, string> = new Map([['₱', 'PHP'], ['€', 'EUR'], ['£', 'GBP']]);
const EVERYDAY = ['PHP', 'USD', 'EUR', 'GBP'];
const SIGN = /\p{Sc}/gu;
const CODE = /(?<!\p{L})([a-z]{3})(?=\s?\d)|(?<=\d)(\s?)([a-z]{3})(?!\p{L})/giu;

const usesSign = (code: string, sign: string) => new Intl.NumberFormat('en', {style: 'currency', currency: code, currencyDisplay: 'narrowSymbol'})
  .formatToParts(0).some(part => part.type === 'currency' && part.value === sign);

/** The currency a sentence names. "$" belongs to many countries, so without the usual one of this person it is a question. */
export function readCurrency(text: string, home: string): {text: string; currency: string | null; unclear: boolean} {
  const named = new Set<string>(), shared = new Set<string>();
  const marked = text.replace(CODE, (whole, before?: string, space?: string, after?: string) => {
    const typed = before ?? after ?? '', code = typed.toUpperCase();
    // "all 3 logos" is not Albanian lek. Only everyday codes count in small letters.
    if (!isDraftCurrency(code) || (typed !== code && !EVERYDAY.includes(code))) return whole;
    named.add(code);
    return (space ?? '') + MONEY;
  }).replace(SIGN, sign => {
    if (sign === MONEY) return sign;
    const code = ONE_MEANING.get(sign);
    if (code) named.add(code); else shared.add(sign);
    return MONEY;
  });
  for (const sign of shared) if (!named.size && usesSign(home, sign)) named.add(home);
  const [only] = named;
  const unclear = named.size > 1 || [...shared].some(sign => !only || !usesSign(only, sign));
  return {text: marked, currency: unclear ? null : only ?? null, unclear};
}

const MONTH = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*';
const DUE_IN = /[,;]?\s*(?:\b(?:and|is)\s+)?\b(?:(?:due|payable|pay)\s+(?:in|within)|due|net|within)\s+(\d{1,3})(?:\s*(days?|weeks?))?\b(?![./-]\d|\s*(?:months?|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec))/i;
const DUE_NOW = /[,;]?\s*\b(?:due|payable)\s+(?:(?:up)?on\s+receipt|today|now)\b/i;
const DUE_SOMEDAY = new RegExp(String.raw`[,;]?\s*\b(?:due|payable)\b(?:\s+(?:on|by|in|at))?(?:\s+(?:the\s+)?[\d./-]+(?:st|nd|rd|th)?(?:\s+months?)?)?(?:\s+(?:of\s+)?${MONTH})?(?:\s+\d{1,2}(?:st|nd|rd|th)?\b)?(?:,?\s+20\d\d)?`, 'i');

/** When it is due, and the sentence without those words. The app has a few payment terms; any other is a question. */
export function readDue(text: string): {rest: string; days: number | null; unclear: boolean} {
  const inDays = DUE_IN.exec(text);
  if (inDays) {
    const days = Number(inDays[1]) * (inDays[2]?.toLowerCase().startsWith('week') ? 7 : 1);
    const known = days === 0 || PAYMENT_TERMS.some(one => one === days);
    return {rest: text.replace(inDays[0], ''), days: known ? days : null, unclear: !known};
  }
  if (DUE_NOW.test(text)) return {rest: text.replace(DUE_NOW, ''), days: 0, unclear: false};
  const someday = DUE_SOMEDAY.test(text);
  return {rest: someday ? text.replace(DUE_SOMEDAY, '') : text, days: null, unclear: someday};
}

/** Finds a name as whole words. Half a word is not a name: "Art" is not in "Start". */
function wordsOf(name: string): RegExp | null {
  const words = name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  return words === '' ? null : new RegExp(`(?<![\\p{L}\\p{N}])${words}(?![\\p{L}\\p{N}])`, 'iu');
}
export const mentions = (text: string, name: string): boolean => wordsOf(name)?.test(text) ?? false;

/** The text without the digits of a name, at the same length. "Studio 54" names no price. */
export function hideDigits(text: string, name: string): string {
  const words = wordsOf(name);
  return words ? text.replace(words, found => found.replace(/\d/g, '_')) : text;
}
