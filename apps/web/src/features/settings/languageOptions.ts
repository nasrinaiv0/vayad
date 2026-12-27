import {fold, type PickerOption} from '../../components/ui/pickerOptions';
import {language, t} from '../../lib/i18n';
import type {Language} from '../../lib/i18n/languages';
import {languages} from '../../lib/markets';

/* Languages the way their speakers look for them: each in its own words, with its name in the language of the app below. */

/** Names of languages in the language of the app. Null for one the browser has no word for. */
function namesIn(code: string): (named: string) => string | null {
  const names = new Intl.DisplayNames([code, 'en'], {type: 'language', fallback: 'none'});
  return named => names.of(named) ?? null;
}

/** "Español" and "español" are the same word, so it is said once. */
const option = (code: string, name: string, translated: string, also: readonly string[]): PickerOption =>
  ({code, name, lang: code, also: [translated, ...also], ...(fold(translated) === fold(name) ? {} : {note: translated})});

/** The languages Vayad itself can speak. */
export function appLanguages(offered: readonly Language[]): readonly PickerOption[] {
  const nameOf = namesIn(language().code), order = new Intl.Collator('en');
  return offered.map(({code, name, english, also = []}) => option(code, name, nameOf(code) ?? english, [english, ...also]))
    .sort((a, b) => order.compare(a.name, b.name));
}

/** The languages this browser can write dates and numbers in. A choice that changes nothing would not be honest. */
export function formatLanguages(): readonly PickerOption[] {
  const nameOf = namesIn(language().code), order = new Intl.Collator('en');
  const own = languages.filter(({code}) => Intl.DateTimeFormat.supportedLocalesOf(code).length > 0)
    .map(({code, name}) => option(code, ownName(code) ?? name, nameOf(code) ?? name, [name])).sort((a, b) => order.compare(a.name, b.name));
  return [{code: 'app', name: t('Same as the app'), note: language().name}, ...own];
}

/** A language in its own words, with the capital that starts a line in a list. */
export function ownName(code: string): string | null {
  const name = new Intl.DisplayNames([code], {type: 'language', fallback: 'none'}).of(code);
  return name === undefined ? null : name.charAt(0).toLocaleUpperCase(code) + name.slice(1);
}
