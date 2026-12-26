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

/** The first of a person's languages that is offered, or English. "zh-Hant-HK" finds "zh-Hant", "es-MX" finds "es". */
export function bestLanguage(wanted: readonly string[], offered: ReadonlySet<string>): string {
  for (const tag of wanted) {
    for (let code = tag; code; code = code.slice(0, Math.max(0, code.lastIndexOf('-')))) {
      const found = offered.has(code) ? code : SAME[code];
      if (found && offered.has(found)) return found;
    }
  }
  return 'en';
}
