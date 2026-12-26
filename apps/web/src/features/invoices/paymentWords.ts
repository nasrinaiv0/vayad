import {methodsText, type PaymentMethod} from '../design/scan';
import type {SnapshotFields} from '../../lib/snapshotFields';

const LIMIT = 1000;

/**
 * An invoice holds its payment methods and one text about paying. The Standard page prints only the text, so the
 * methods are repeated in it. A design prints the methods itself, so there the text holds only what is said besides.
 */
export function extraWords(fields: SnapshotFields): string {
  const said = fields.payment_instructions ?? '';
  const repeated = methodsText(fields.payment_methods ?? []);
  if (!repeated) return said;
  if (said.trim() === repeated) return '';
  return said.startsWith(repeated + '\n\n') ? said.slice(repeated.length + 2) : said;
}

export function withPayment(fields: SnapshotFields, methods: readonly PaymentMethod[], extra: string): SnapshotFields {
  const repeated = methodsText(methods);
  const standard = !fields.presentation?.design;
  const words = !extra.trim() ? repeated : standard && repeated ? repeated + '\n\n' + extra : extra;
  return {...fields, payment_methods: methods.length ? [...methods] : null, payment_instructions: [...words].slice(0, LIMIT).join('') || null};
}

/** The most that can be typed besides the methods. */
export const extraLimit = (methods: readonly PaymentMethod[]) => Math.max(0, LIMIT - [...methodsText(methods)].length - 2);

export const sameMethod = (a: PaymentMethod, b: PaymentMethod) => a.name === b.name && a.details === b.details && a.code === b.code;

/** What this invoice shows after its owner changed the saved methods: changed and new ones are on, removed ones are off. */
export function followSaved(on: readonly PaymentMethod[], before: readonly PaymentMethod[], after: readonly PaymentMethod[], most: number): PaymentMethod[] {
  const has = (list: readonly PaymentMethod[], method: PaymentMethod) => list.some(other => sameMethod(other, method));
  const kept = after.filter(method => has(on, method) || !has(before, method));
  const own = on.filter(method => !has(before, method) && !has(after, method));
  return [...own, ...kept].slice(0, most);
}
