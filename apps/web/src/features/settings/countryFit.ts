import {isDraftCurrency} from '../../lib/markets';
import {regionOf, type DateOrder} from '../../lib/regions';
import {firstOffered} from '../../lib/i18n/languages';

export interface Suggestion {
  /** Null where a country has no money of its own, or none that Vayad can count with. */
  currency: string | null;
  dates: DateOrder;
  /** A language of the country that Vayad speaks. Null when the app already speaks one that people there use. */
  language: string | null;
}

/** What usually fits a country. It only fills in a question: nothing changes until the person says so. */
export function suggestionFor(country: string, speaks: string, offered: ReadonlySet<string>): Suggestion | null {
  const region = regionOf(country);
  if (!region) return null;
  const spoken = region.languages.some(code => firstOffered([code], new Set([speaks])) !== null);
  return {currency: region.currencies.find(isDraftCurrency) ?? null, dates: region.dates, language: spoken ? null : firstOffered(region.languages, offered)};
}
