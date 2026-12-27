import data from '../../../../contracts/markets/regions.json' with {type: 'json'};
import type {DateFormat} from './preferences';

/* What a country suggests, from official data: contracts/markets/README.md. It is a file of its own, so that only the
   pages that need it load it. */

export type DateOrder = Exclude<DateFormat, 'auto'>;
export interface Region {
  /** What people pay with, the most used first. Antarctica has none. */
  currencies: readonly string[];
  dates: DateOrder;
  /** What people speak there, the most used first. */
  languages: readonly string[];
  calling: string | null;
}

const isOrder = (value: string): value is DateOrder => value === 'dmy' || value === 'mdy' || value === 'ymd';
const regions: ReadonlyMap<string, Region> = new Map(Object.entries(data).map(([code, {dates, ...rest}]) =>
  [code, {...rest, dates: isOrder(dates) ? dates : 'dmy'}]));

export const regionOf = (country: string): Region | null => regions.get(country) ?? null;

/** The time zones of a place. Browsers offer them under one of two names, and some not at all. */
function zonesOf(country: string): readonly unknown[] {
  const place = new Intl.Locale('und', {region: country});
  const ask: unknown = Reflect.get(place, 'getTimeZones');
  const zones: unknown = typeof ask === 'function' ? Reflect.apply(ask, place, []) : Reflect.get(place, 'timeZones');
  return Array.isArray(zones) ? zones : [];
}

const pause = () => new Promise<void>(done => { setTimeout(done); });

/**
 * Where the device is. The time zone says it best: many phones outside the United States are set to its English.
 * Browsers only answer "which zones has this place", which takes a moment for all of them, so this lets taps in between.
 */
export async function findDeviceCountry(zone = Intl.DateTimeFormat().resolvedOptions().timeZone, languages: readonly string[] = navigator.languages): Promise<string | null> {
  const spoken = languages.flatMap(tag => new Intl.Locale(tag).region ?? []).filter(region => regions.has(region));
  let asked = 0;
  for (const country of new Set([...spoken, ...regions.keys()])) {
    if (zonesOf(country).includes(zone)) return country;
    if (++asked % 8 === 0) await pause();
  }
  return spoken[0] ?? null;
}
