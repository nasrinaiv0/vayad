import {BORROWED, LANGUAGES, type Language} from './languages';
import {format, parse, type Part, type Values} from './message';

/**
 * The words of the app in the chosen language. The English text is the key, so English needs no file and a text
 * without a translation shows in English. `load.ts` fetches the words before any other module of the app is read, so
 * texts in constants are translated too. Choosing another language therefore reloads the page.
 */
export type Words = Readonly<Record<string, string>>;

/** What happens to a text that has no translation. In the released app: nothing, it stays English. */
export interface Without {report?: (text: string) => void; write?: (english: readonly Part[]) => readonly Part[]}

let current: Language = LANGUAGES[0] ?? {code: 'en', name: 'English', english: 'English'};
let locales: string[] = ['en'];
let words: Words = {};
let without: Without = {};
const read = new Map<string, readonly Part[]>();

export const language = (): Language => current;

/** Called once, before the app starts. */
export function speak(next: Language, itsWords: Words, unknown: Without = {}): void {
  current = next;
  locales = [next.code, ...BORROWED[next.code] ?? [], 'en'];
  words = itsWords;
  without = unknown;
  read.clear();
}

function parts(text: string, context: string | undefined): readonly Part[] {
  const key = context ? context + '|' + text : text;
  const known = read.get(key);
  if (known) return known;
  const translated = words[key];
  let found: readonly Part[];
  if (translated === undefined && current.code !== 'en') {
    without.report?.(key);
    found = without.write?.(parse(text)) ?? parse(text);
  } else {
    // A broken translation never takes a screen down. The checker refuses such a file before it gets here.
    try { found = parse(translated || text); } catch { found = parse(text); }
  }
  read.set(key, found);
  return found;
}

/** `t('Save invoice')`, `t('{count, plural, one {# invoice} other {# invoices}}', {count})`. The context tells two meanings of one word apart. */
export const t = (text: string, values: Values = {}, context?: string): string => format(parts(text, context), values, locales);

/** The same for a sentence with elements in it. `T` in T.tsx is the way to use it. */
export const pieces = <Element>(text: string, values: Values, tags: Readonly<Record<string, (inner: ReadonlyArray<string | Element>) => Element>>) =>
  format(parts(text, undefined), values, locales, tags);
