const FIRST = 'INV-0001';
const LONGEST = 80;
const LAST_DIGITS = /^(.*[^0-9])?([0-9]+)([^0-9]*)$/, YEAR = /^20[2-9][0-9]$/, HAS_YEAR = /(?:^|[^0-9])20[2-9][0-9](?:[^0-9]|$)/, BEFORE_MONTH = /^(.*[^0-9])?([0-9]+)(([/.-])(?:0?[1-9]|1[0-2])\4)$/;
interface Parts {before: string; digits: string; after: string}

/**
 * What stands before the counted digits, the digits, and what follows them. The last digits count, unless they are the
 * year: 12/2026, FV 004/2026 and 5/12/2026, which is number, month and year. INV-2026-2045 has its year already.
 * The database follows the same rule in number_parts().
 */
function partsOf(number: string): Parts | null {
  const [found, before = '', digits = '', after = ''] = LAST_DIGITS.exec(number) ?? [];
  if (found === undefined) return null;
  const [earlier, start = '', counted = '', rest = ''] = YEAR.test(digits) && !HAS_YEAR.test(before) ? BEFORE_MONTH.exec(before) ?? LAST_DIGITS.exec(before) ?? [] : [];
  return earlier === undefined ? {before, digits, after} : {before: start, digits: counted, after: rest + digits + after};
}
const written = ({before, digits, after}: Parts) => before + digits + after;

/** The number after this one, written the same way: INV-0103 is followed by INV-0104. Empty when an invoice has no room for it. */
export function numberAfter(last: string): string {
  const parts = partsOf(last);
  if (!parts) return FIRST;
  const next = written({...parts, digits: String(BigInt(parts.digits) + 1n).padStart(parts.digits.length, '0')});
  return next.length > LONGEST ? '' : next;
}

/** Whether both are written the same way and the first one is higher. */
export function isHigher(number: string, than: string): boolean {
  const [one, other] = [partsOf(number), partsOf(than)];
  return one !== null && other !== null && one.before.toLowerCase() === other.before.toLowerCase() && one.after.toLowerCase() === other.after.toLowerCase()
    && BigInt(one.digits) > BigInt(other.digits);
}

/** An account doesn't know the numbers that went out before it, or without being saved. This device does. */
export function nextFree(counted: string, last: string): string {
  const own = numberAfter(last);
  return last && (counted === FIRST || isHigher(own, counted)) ? own : counted;
}
