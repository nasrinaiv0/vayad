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
export const moneyRule = (digits: number, zero = true): AmountRule => ({digits, most: 999_999_999.9999, zero, like: digits ? '1500 or 1500.50' : '1500'});
export const QUANTITY: AmountRule = {digits: 3, most: 999_999.999, zero: false, like: '2 or 2.5'};
export const PERCENT: AmountRule = {digits: 2, most: 100, zero: true, like: '12 or 12.5'};

/** 1,500,000 and 15,00,000, or 1.500.000. */
const GROUPED = {',': /^(?:\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3})$/, '.': /^\d{1,3}(?:\.\d{3})+$/};
type Mark = keyof typeof GROUPED;
const isMark = (value: string | undefined): value is Mark => value === ',' || value === '.';
const count = (text: string, mark: Mark) => text.split(mark).length - 1;
/** The mark between thousands where the person lives, when it is a comma or a dot. */
const thousandsMark = () => new Intl.NumberFormat(displayLocale(), {useGrouping: true}).formatToParts(1_234_567).find(({type}) => type === 'group')?.value;

const unclear = ({like}: AmountRule): Amount => ({problem: `Write this like ${like}.`});

function plain(whole: string, fraction: string, rule: AmountRule): Amount {
  // Zeros past the last decimal change nothing.
  if (/[1-9]/.test(fraction.slice(rule.digits))) return unclear(rule);
  const kept = fraction.slice(0, rule.digits), value = (whole.replace(/^0+(?=\d)/, '') || '0') + (kept && '.' + kept);
  if (Number(value) > rule.most) return {problem: `The highest number here is ${Math.floor(rule.most).toLocaleString('en-US')}.`};
  return rule.zero || /[1-9]/.test(value) ? {value} : {problem: 'Write a number above 0.'};
}

/**
 * Reads 1,500.50 and 1.500,50, with or without a currency beside it. The last mark is the decimal one unless three digits
 * follow it: then it stands between thousands where the person lives, and otherwise nobody can tell 1500 from 1.50.
 */
export function readAmount(typed: string, rule: AmountRule): Amount {
  const text = typed.replace(/[\s'’]/g, '').replace(/^\p{L}{0,3}\p{Sc}?(?=[\d.,])/u, '').replace(/(\d)(?:\p{Sc}|\p{L}{2,3}|[.,])$/u, '$1');
  if (!/^[\d.,]*\d$/.test(text)) return unclear(rule);
  const at = Math.max(text.lastIndexOf('.'), text.lastIndexOf(',')), mark = text[at];
  if (!isMark(mark)) return plain(text, '', rule);
  const other: Mark = mark === '.' ? ',' : '.', whole = text.slice(0, at), fraction = text.slice(at + 1);
  if (count(text, other) > 0) {
    return count(text, mark) === 1 && GROUPED[other].test(whole) ? plain(whole.replaceAll(other, ''), fraction, rule) : unclear(rule);
  }
  if (count(text, mark) > 1) return GROUPED[mark].test(text) ? plain(text.replaceAll(mark, ''), '', rule) : unclear(rule);
  if (fraction.length === 3 && /^[1-9]\d{0,2}$/.test(whole)) {
    const thousands = thousandsMark() === mark;
    if (rule.digits === 0 || (thousands && (rule.digits < 3 || mark === ','))) return plain(whole + fraction, '', rule);
    if (rule.digits < 3) return {problem: `Is this ${whole + fraction} or ${whole}.${fraction.slice(0, rule.digits)}? Write it that way.`};
  }
  return plain(whole, fraction, rule);
}

/** Whether one exact decimal is larger than another. */
export function isMore(value: string, than: string): boolean {
  const places = Math.max(...[value, than].map(text => (text.split('.')[1] ?? '').length));
  const exact = (text: string) => { const [whole = '0', fraction = ''] = text.split('.'); return BigInt(whole + fraction.padEnd(places, '0')); };
  return exact(value) > exact(than);
}
