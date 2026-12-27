import {amountToType, EXACT, moneyRule, PERCENT, QUANTITY, readAmount, type AmountRule} from './amount';
import type {DraftLine} from './draft';
import {currencyDigits} from './markets';

export type LineAmount = 'quantity' | 'unit_price' | 'discount_percent' | 'discount_amount' | 'tax_percent';
const NAMES: ReadonlyArray<readonly [LineAmount, string]> = [
  ['quantity', 'quantity'], ['unit_price', 'price'], ['discount_percent', 'discount'], ['discount_amount', 'discount'], ['tax_percent', 'tax']];

export function lineRule(field: LineAmount, currency: string): AmountRule {
  if (field === 'quantity') return QUANTITY;
  return field === 'unit_price' || field === 'discount_amount' ? moneyRule(currencyDigits(currency) ?? 2) : PERCENT;
}

/** Why a number of an item can't be used, or nothing. A discount or tax may stay empty. */
export function lineProblem(line: DraftLine, field: LineAmount, currency: string): string {
  const text = line[field] ?? '';
  if (!text.trim() && field !== 'quantity' && field !== 'unit_price') return '';
  if (text === '…') return 'Number too long. Replace the … with a shorter number.';
  const rule = lineRule(field, currency), read = readAmount(text, rule);
  if ('problem' in read) return read.problem;
  // What the field understood is kept as an exact decimal, and so 1.500 dinars stay one and a half where a dot stands between thousands.
  // Anything else that the service would read in another way is asked about first: it takes 1.500 pesos for 1.50.
  const kept = /^\d+(?:\.\d+)?$/.test(text) ? readAmount(text, rule, EXACT) : null;
  return kept && 'value' in kept ? '' : `Is this ${amountToType(read.value)}? Write it that way.`;
}

/** The first number that can't be used, for the places that show the whole invoice. */
export function wrongAmount(lines: readonly DraftLine[], currency: string): string {
  for (const [index, line] of lines.entries()) {
    const wrong = NAMES.find(([field]) => lineProblem(line, field, currency));
    if (wrong) return `Check the ${wrong[1]} of item ${index + 1}.`;
  }
  return '';
}
