import {bestLanguage, LANGUAGES, type Language} from './languages';
import {format, parse, type Part, type Values} from './message';

/**
 * The words of the app in the chosen language. The English text is the key, so English needs no file and a text
 * without a translation shows in English. `loadLanguage` runs before any other module of the app is read, so texts
 * in constants are translated too. Choosing another language therefore reloads the page.
 */
type Words = Readonly<Record<string, string>>;

const KEY = 'vayad.language';
const files = import.meta.glob<Words>(['../../../../../contracts/languages/*.json', '!**/index.json'], {import: 'default'});
const codeOf = (path: string) => path.slice(path.lastIndexOf('/') + 1, -'.json'.length);
const loaders = new Map(Object.entries(files).map(([path, load]) => [codeOf(path), load]));

/** Only languages with a finished file can be chosen. */
export const OFFERED: readonly Language[] = LANGUAGES.filter(({code}) => code === 'en' || loaders.has(code));
const codes = new Set(OFFERED.map(({code}) => code));

let current: Language = LANGUAGES[0] ?? {code: 'en', name: 'English', english: 'English'};
let words: Words = {};
const read = new Map<string, readonly Part[]>();

export const language = (): Language => current;
/** The person's own choice, or null while Vayad follows the device. */
export function chosenLanguage(): string | null {
  try { const code = localStorage.getItem(KEY); return code && codes.has(code) ? code : null; } catch { return null; }
}

export async function loadLanguage(): Promise<void> {
  const code = chosenLanguage() ?? bestLanguage(navigator.languages, codes);
  const next = OFFERED.find(offered => offered.code === code), load = loaders.get(code);
  if (!next || !load) return;
  try {
    words = await load();
    current = next;
  } catch {
    // Offline before this language was ever opened: English is part of the app itself.
    return;
  }
  document.documentElement.lang = next.code;
  document.documentElement.dir = next.dir ?? 'ltr';
}

/** Keeps the choice. The caller saves open work first and then reloads the page. */
export function chooseLanguage(code: string | null): void {
  if (code === null) localStorage.removeItem(KEY); else if (codes.has(code)) localStorage.setItem(KEY, code);
}

function parts(text: string, context: string | undefined): readonly Part[] {
  const key = context ? context + '|' + text : text;
  const known = read.get(key);
  if (known) return known;
  let found: readonly Part[];
  // A broken translation never takes a screen down. The checker refuses such a file before it gets here.
  try { found = parse(words[key] ?? text); } catch { found = parse(text); }
  read.set(key, found);
  return found;
}

/** `t('Save draft')`, `t('{count, plural, one {# draft} other {# drafts}}', {count})`. The context tells two meanings of one word apart. */
export const t = (text: string, values: Values = {}, context?: string): string => format(parts(text, context), values, current.code);

/** The same for a sentence with elements in it. `T` in T.tsx is the way to use it. */
export const pieces = <Element>(text: string, values: Values, tags: Readonly<Record<string, (inner: ReadonlyArray<string | Element>) => Element>>) =>
  format(parts(text, undefined), values, current.code, tags);
