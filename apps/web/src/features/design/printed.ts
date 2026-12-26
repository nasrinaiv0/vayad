import {currencyDigits} from '../../lib/markets';

/**
 * How premium invoices print amounts and dates, on screen and in the PDF (`_amount` and `_day` in
 * design_pdf.py). A client gets the same page whatever language or date style its sender uses in the app.
 */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "12096.5" -> "12,096.50", by text so no amount is rounded. */
export function printedAmount(currency: string, value: string | null): string | null {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value ?? '');
  if (!match) return value || null;
  const [, sign = '', whole = '0', fraction = ''] = match;
  const cents = fraction.padEnd(currencyDigits(currency) ?? 2, '0');
  return sign + whole.replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+$)/g, ',') + (cents && '.' + cents);
}
export function printedTotal(currency: string, value: string | null): string | null {
  const amount = printedAmount(currency, value);
  return amount && `${currency} ${amount}`;
}
/** "2026-12-10" -> "Dec 10, 2026" (a date, not an instant: no time zone shift). */
export function printedDay(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  const month = MONTHS[Number(match?.[2]) - 1];
  return match && month ? `${month} ${Number(match[3])}, ${match[1]}` : value;
}
