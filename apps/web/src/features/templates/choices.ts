import type {TemplateSpec} from '../design/spec';

/** One page in the carousel or the grid. Null is the free Standard invoice. */
export interface Choice { key: string; name: string; design: TemplateSpec | null }
export const STANDARD: Choice = {key: 'standard', name: 'Standard', design: null};

/** A saved design comes back from the database with its keys in another order. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  const left = Object.entries(a), right = new Map(Object.entries(b));
  return left.length === right.size && left.every(([key, value]) => right.has(key) && same(value, right.get(key)));
}

/**
 * Standard, then the collection. A design of the owner's own (customised, or made with Aries) is in no
 * collection and comes first. `mine` lists such designs, so one that was just replaced can be chosen again.
 */
export function choicesFor(mine: readonly (TemplateSpec | null)[], designs: readonly TemplateSpec[]): Choice[] {
  const own = mine.filter(design => design !== null).filter((design, i, all) =>
    !designs.some(other => same(other, design)) && all.findIndex(other => same(other, design)) === i);
  return [...own.map((design, i) => ({key: 'own-' + (own.length - i), name: design.name, design})), STANDARD,
    ...designs.map(design => ({key: design.name, name: design.name, design}))];
}
export const isOwn = (choice: Choice) => choice.key.startsWith('own-');
export const indexOfDesign = (choices: readonly Choice[], design: TemplateSpec | null) => Math.max(0, choices.findIndex(choice => same(choice.design, design)));
