import {groupDecimal} from './format';
import {currencyDigits} from './markets';
import {displayLocale} from './preferences';

interface Marks {digits: readonly string[]; group: string; decimal: string}

/** The ten digits of a person's format and the marks it puts between them: 1,234.50 or 1.234,50. */
function marksOf(locale: string): Marks {
  const parts = new Intl.NumberFormat(locale).formatToParts(12345.6);
  const mark = (type: 'group' | 'decimal', other: string) => parts.find(part => part.type === type)?.value ?? other;
  return {digits: Array.from({length: 10}, (_, digit) => new Intl.NumberFormat(locale).format(digit)), group: mark('group', ','), decimal: mark('decimal', '.')};
}

const GROUPED = /^\d{1,3}(?:G\d{2,3})*G\d{3}$/, PLAIN = /^\d+$/, CENTS = /^(\d+)[.,](\d{1,2})$/;

/**
 * An amount as a person types it, in the plain form the service reads: 100,50 becomes 100.50 where a comma stands before the
 * cents. Null when the marks don't fit the person's format, so that nothing is ever recorded a hundred times too large.
 */
export function typedAmount(typed: string, currency: string, locale = displayLocale()): string | null {
  const {digits, group, decimal} = marksOf(locale), places = currencyDigits(currency) ?? 2;
  const plain = Array.from(typed).map(char => { const digit = digits.indexOf(char); return digit < 0 ? char : String(digit); }).join('').replace(/[\s'’]/g, '');
  // Some phones offer only the other mark. With one or two digits after it, it can't stand between thousands.
  const cents = CENTS.exec(plain);
  const [whole = '', fraction, ...rest] = cents ? cents.slice(1) : plain.split(decimal);
  if (rest.length || (fraction !== undefined && (!PLAIN.test(fraction) || fraction.length > places))) return null;
  if (!PLAIN.test(whole) && !GROUPED.test(whole.split(group).join('G'))) return null;
  return whole.replace(/\D/g, '').replace(/^0+(?=\d)/, '') + (fraction === undefined ? '' : '.' + fraction);
}

/** A stored amount the way this person would type it. */
export const amountToType = (amount: string, locale = displayLocale()): string => amount.replace('.', marksOf(locale).decimal);

/** How an amount in this currency is written, with as many decimals as it has: 1,234.50, or 1,234 in yen. */
export const amountExample = (currency: string): string => {
  const places = currencyDigits(currency) ?? 2;
  return groupDecimal(places ? '1234.' + '5'.padEnd(places, '0') : '1234');
};
