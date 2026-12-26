import list from '../../../../../contracts/languages/index.json' with {type: 'json'};

export interface Language {
  code: string;
  /** In its own words, the way its speakers look for it. */
  name: string;
  english: string;
  also?: readonly string[];
  dir?: 'rtl';
}

const known = (value: string): value is 'rtl' => value === 'rtl';
export const LANGUAGES: readonly Language[] = list.map(({dir, ...language}: Omit<Language, 'dir'> & {dir?: string}) =>
  dir && known(dir) ? {...language, dir} : language);

/** Old and regional codes that browsers and phones still send. */
const SAME: Readonly<Record<string, string>> = {tl: 'fil', in: 'id', 'zh-TW': 'zh-Hant', 'zh-HK': 'zh-Hant', 'zh-MO': 'zh-Hant', zh: 'zh-Hans', pt: 'pt-BR'};

/** Whose number and date rules a browser uses when it doesn't know a language. Filipino counts and names its months the same way. */
export const BORROWED: Readonly<Record<string, readonly string[]>> = {ceb: ['fil']};

/** The first of these languages that is offered, or null. "zh-Hant-HK" finds "zh-Hant", "es-MX" finds "es". */
export function firstOffered(wanted: readonly string[], offered: ReadonlySet<string>): string | null {
  for (const tag of wanted) {
    for (let code = tag; code; code = code.slice(0, Math.max(0, code.lastIndexOf('-')))) {
      const found = offered.has(code) ? code : SAME[code];
      if (found && offered.has(found)) return found;
    }
  }
  return null;
}

/** The language for a device: the best of its own that is offered, or English. */
export const bestLanguage = (wanted: readonly string[], offered: ReadonlySet<string>): string => firstOffered(wanted, offered) ?? 'en';
