import {speak, type Words} from './index';
import {bestLanguage, LANGUAGES, type Language} from './languages';

/* Which language, and where its words come from. Each language is a small file of its own. */

const KEY = 'vayad.language';
const files = import.meta.glob<Words>(['../../../../../contracts/languages/*.json', '!**/index.json'], {import: 'default'});
const codeOf = (path: string) => path.slice(path.lastIndexOf('/') + 1, -'.json'.length);
const loaders = new Map(Object.entries(files).map(([path, load]) => [codeOf(path), load]));

/** Only languages with a finished file can be chosen. */
export const OFFERED: readonly Language[] = LANGUAGES.filter(({code}) => code === 'en' || loaders.has(code));
export const offeredCodes: ReadonlySet<string> = new Set(OFFERED.map(({code}) => code));

/** The person's own choice, or null while Vayad follows the device. */
export function chosenLanguage(): string | null {
  try {
    const code = localStorage.getItem(KEY);
    return code !== null && offeredCodes.has(code) ? code : null;
  } catch { return null; }
}
export const deviceLanguage = (): string => bestLanguage(navigator.languages, offeredCodes);

/** While Vayad is being built, a text without a translation is named once in the console. */
const missing = import.meta.env.DEV ? (text: string) => console.warn('No translation yet: ' + text) : null;

/** Runs before the app is read. Without a connection and without a copy of the words the app opens in English. */
export async function loadLanguage(): Promise<void> {
  const code = chosenLanguage() ?? deviceLanguage();
  const next = LANGUAGES.find(known => known.code === code), load = loaders.get(code);
  if (!next || !load) return;
  try { speak(next, await load(), missing); } catch { return; }
  document.documentElement.lang = next.code;
  document.documentElement.dir = next.dir ?? 'ltr';
}

/**
 * Keeps the choice, or follows the device with null, and opens the page again in that language. What people typed is
 * saved when a page goes away. Returns false, and changes nothing, when the words can't be fetched or the choice can't be kept.
 */
export async function changeLanguage(code: string | null): Promise<boolean> {
  try {
    await loaders.get(code ?? deviceLanguage())?.();
    if (code === null) localStorage.removeItem(KEY); else localStorage.setItem(KEY, code);
  } catch { return false; }
  location.reload();
  return true;
}
