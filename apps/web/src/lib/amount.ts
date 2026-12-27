import {currencies} from './markets';
import {displayLocale} from './preferences';

/** A number someone typed: the exact decimal the service reads, or why it can't be read. */
export type Amount = {value: string} | {problem: string};
export interface AmountRule {
  /** The decimals it can have: 2 for pesos, none for yen. */
  digits: number;
  most: number;
  zero: boolean;
  /** How to write it, for the message. */
  like: string;
}
export const moneyRule = (digits: number, zero = true, most = 999_999_999.9999): AmountRule => ({digits, most, zero, like: digits ? '1500 or 1500.50' : '1500'});
/** The total of an invoice can be this much, and so can what is paid of it. A price stops at nine digits. */
export const HIGHEST_TOTAL = 999_999_999_999.9999;
export const QUANTITY: AmountRule = {digits: 3, most: 999_999.999, zero: false, like: '2 or 2.5'};
/** The format of a number as the service keeps it: 1500.50. */
export const EXACT = 'en-US';
export const PERCENT: AmountRule = {digits: 2, most: 100, zero: true, like: '12 or 12.5'};

/** 1,500,000 and 15,00,000, or 1.500.000. */
const GROUPED = {',': /^(?:\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3})$/, '.': /^\d{1,3}(?:\.\d{3})+$/};
type Mark = keyof typeof GROUPED;
const isMark = (value: string | undefined): value is Mark => value === ',' || value === '.';
const count = (text: string, mark: Mark) => text.split(mark).length - 1;
/** A mark the person's own format uses, such as the comma in 1.234,50. */
const markOf = (type: 'group' | 'decimal', locale: string) => new Intl.NumberFormat(locale, {useGrouping: true}).formatToParts(1_234_567.8).find(part => part.type === type)?.value;
const LATIN_MARK: ReadonlyMap<string, string> = new Map([['٫', '.'], ['٬', ',']]);
/** Whether this person writes the mark between thousands, as the dot of 1.500.000 is in Jakarta and in Berlin. */
export function isBetweenThousands(mark: string, locale = displayLocale()): boolean {
  const group = markOf('group', locale) ?? '';
  return (LATIN_MARK.get(group) ?? group) === mark;
}

const moneyWords = new Map<string, ReadonlySet<string>>();
/** Whether letters beside a number name money, as PHP, Rp and kr do. "5 mil" is five thousand to many people, so other words are asked about. */
function isMoney(word: string, locale: string): boolean {
  const sign = (place: string, code: string, currencyDisplay: 'symbol' | 'narrowSymbol') =>
    new Intl.NumberFormat(place, {style: 'currency', currency: code, currencyDisplay}).formatToParts(1).find(part => part.type === 'currency')?.value ?? code;
  const known = moneyWords.get(locale) ?? new Set(currencies.flatMap(({code}) =>
    [code, sign(locale, code, 'symbol'), sign(locale, code, 'narrowSymbol'), sign('en', code, 'symbol'), sign('en', code, 'narrowSymbol')].map(text => text.toLowerCase())));
  moneyWords.set(locale, known);
  return known.has(word.toLowerCase());
}
/** A number with the sign or the word of its money before or after it: Rs. 500, US$1,500, 1500 kr. */
const WRITTEN = /^(?:(\p{L}{1,3})\.?)?(\p{Sc}?)([\d.,]*\d)[.,]?(\p{Sc}?)(?:(\p{L}{2,3})\.?)?(\p{Sc}?)$/u;
/** A space or an apostrophe inside a number stands before three digits, as in 1 500 and 1'500. */
const LOOSE = /\d[\s'’]+(?!\d{3}(?!\d))\d/;

/** An exact decimal the way this person writes it: 1500.50, or 1500,50. */
export const amountToType = (value: string, locale = displayLocale()): string => value.replace('.', markOf('decimal', locale) ?? '.');

/** Digits and marks of another script, such as ٣٠٠٫٥, as 300.5. */
function inLatin(typed: string, locale: string): string {
  if (!/[^\p{ASCII}]/u.test(typed)) return typed;
  const digits = Array.from({length: 10}, (_, digit) => new Intl.NumberFormat(locale).format(digit));
  return Array.from(typed, char => { const digit = digits.indexOf(char); return digit < 0 ? char : String(digit); }).join('').replaceAll('٫', '.').replaceAll('٬', ',');
}

const unclear = ({like}: AmountRule, locale: string): Amount => ({problem: `Write this like ${amountToType(like, locale)}.`});

function plain(whole: string, fraction: string, rule: AmountRule, locale: string): Amount {
  // Zeros past the last decimal change nothing.
  if (/[1-9]/.test(fraction.slice(rule.digits))) return unclear(rule, locale);
  const kept = fraction.slice(0, rule.digits), value = (whole.replace(/^0+(?=\d)/, '') || '0') + (kept && '.' + kept);
  if (Number(value) > rule.most) return {problem: `The highest number here is ${Math.floor(rule.most).toLocaleString(locale)}.`};
  return rule.zero || /[1-9]/.test(value) ? {value} : {problem: 'Write a number above 0.'};
}

/**
 * Reads 1,500.50 and 1.500,50, with or without a currency beside it. The last mark is the decimal one unless three digits
 * follow it: then it stands between thousands where the person lives, and otherwise nobody can tell 1500 from 1.50.
 */
export function readAmount(typed: string, rule: AmountRule, locale = displayLocale()): Amount {
  const latin = inLatin(typed, locale), [, before, sign, text = '', signAfter, after, signLast] = LOOSE.test(latin) ? [] : WRITTEN.exec(latin.replace(/[\s'’]/g, '')) ?? [];
  if (!text || (before && !sign && !isMoney(before, locale)) || (after && !signAfter && !signLast && !isMoney(after, locale))) return unclear(rule, locale);
  const at = Math.max(text.lastIndexOf('.'), text.lastIndexOf(',')), mark = text[at];
  if (!isMark(mark)) return plain(text, '', rule, locale);
  const other: Mark = mark === '.' ? ',' : '.', whole = text.slice(0, at), fraction = text.slice(at + 1);
  if (count(text, other) > 0) {
    return count(text, mark) === 1 && GROUPED[other].test(whole) ? plain(whole.replaceAll(other, ''), fraction, rule, locale) : unclear(rule, locale);
  }
  if (count(text, mark) > 1) return GROUPED[mark].test(text) ? plain(text.replaceAll(mark, ''), '', rule, locale) : unclear(rule, locale);
  if (fraction.length === 3 && /^[1-9]\d{0,2}$/.test(whole)) {
    if (rule.digits === 0 || isBetweenThousands(mark, locale)) return plain(whole + fraction, '', rule, locale);
    if (rule.digits < 3) return {problem: `Is this ${whole + fraction} or ${amountToType(`${whole}.${fraction.slice(0, rule.digits)}`, locale)}? Write it that way.`};
  }
  return plain(whole, fraction, rule, locale);
}

/** Whether one exact decimal is larger than another. */
export function isMore(value: string, than: string): boolean {
  const places = Math.max(...[value, than].map(text => (text.split('.')[1] ?? '').length));
  const exact = (text: string) => { const [whole = '0', fraction = ''] = text.split('.'); return BigInt(whole + fraction.padEnd(places, '0')); };
  return exact(value) > exact(than);
}
