import regions from '../../../../../contracts/markets/regions.json' with {type: 'json'};
import type {components} from '../../schema';
import {isString} from '../../lib/api';

/** How a client can be reached. Empty means unknown. The columns and their rules are those of `workspace_clients`. */
export type Ways = Omit<components['schemas']['Reach'], 'id' | 'name' | 'email'>;
export type Handle = 'messenger' | 'instagram' | 'telegram';

export const NO_WAYS: Ways = {phone: '', messenger: '', instagram: '', telegram: '', channel: '', opted_out: false};

const CHANNELS: ReadonlySet<unknown> = new Set<Ways['channel']>(['', 'email', 'whatsapp', 'messenger', 'instagram', 'viber', 'telegram', 'line', 'sms']);
const isChannel = (value: unknown): value is Ways['channel'] => CHANNELS.has(value);

/** The ways inside a stored record. A record from before they existed has none. */
export function waysOf(record: object): Ways {
  const read = (key: Handle | 'phone') => { const value: unknown = Reflect.get(record, key); return isString(value) ? value : ''; };
  const channel: unknown = Reflect.get(record, 'channel');
  return {phone: read('phone'), messenger: read('messenger'), instagram: read('instagram'), telegram: read('telegram'),
    channel: isChannel(channel) ? channel : '', opted_out: Reflect.get(record, 'opted_out') === true};
}

/* ---- Phone numbers ---------------------------------------------------------------------------- */

const CODES: ReadonlyMap<string, string> = new Map(Object.entries(regions).flatMap(([code, {calling}]) => calling ? [[code, calling]] : []));
/** The country most people mean where several share one code. */
const MAIN: Readonly<Record<string, string>> = {1: 'US', 44: 'GB', 7: 'RU', 39: 'IT', 61: 'AU', 47: 'NO', 358: 'FI', 212: 'MA'};

export const callingCode = (country: string): string => CODES.get(country) ?? '';
export const callingCountries: readonly string[] = [...CODES.keys()];
/** A place without a calling code of its own starts at the Philippines, like the other settings. */
export const homeCountry = (country: string): string => CODES.has(country) ? country : 'PH';

/** Digits of every script as 0 to 9, so a number typed on an Arabic keyboard works too. */
function plainDigits(text: string): string {
  return text.replace(/\p{Nd}/gu, digit => {
    let zero = digit.codePointAt(0) ?? 0;
    const value = zero;
    while (value - zero < 9 && /\p{Nd}/u.test(String.fromCodePoint(zero - 1))) zero -= 1;
    return String((value - zero) % 10);
  });
}

/** The rule of the database, so nothing is refused after the person pressed Save. */
export const isPhone = (value: string) => /^\+[1-9]\d{6,14}$/.test(value);

/**
 * What the person typed, as one number such as "+639170000000". Empty stays empty, and null can't be a phone number.
 * A number that starts with a plus sign or 00 brings its own country.
 */
export function readPhone(typed: string, country: string): string | null {
  const text = plainDigits(typed).trim();
  if (!/^[\d+ ().,/\u00a0\u2010-\u2015-]*$/.test(text)) return null;
  let digits = text.replace(/\D/g, '');
  if (!digits) return text.includes('+') ? null : '';
  const start = text.replace(/^[^\d+]+/, '');
  if (start.startsWith('00')) digits = digits.slice(2);
  else if (!start.startsWith('+')) {
    const code = CODES.get(country);
    if (!code) return null;
    // The first zero is only dialled inside the country. Italy keeps it.
    if (digits.startsWith('0') && code !== '39') digits = digits.slice(1);
    // Ten digits after the code are a whole number, so the person typed the code too.
    if (!digits.startsWith(code) || digits.length - code.length < 10) digits = code + digits;
  }
  return isPhone('+' + digits) ? '+' + digits : null;
}

/** The country and the rest of a saved number. Among countries that share a code, `home` wins when it is one of them. */
export function splitPhone(phone: string, home: string): {country: string; rest: string} {
  const digits = phone.slice(1);
  for (const length of [3, 2, 1]) {
    const code = digits.slice(0, length), sharing = callingCountries.filter(country => CODES.get(country) === code);
    if (sharing[0]) return {country: sharing.includes(home) ? home : MAIN[code] ?? sharing[0], rest: digits.slice(length)};
  }
  return {country: home, rest: phone};
}

/** A number in groups, so people can check it: "+63 917 000 0000". */
export function shownPhone(phone: string): string {
  if (!isPhone(phone)) return phone;
  const {country, rest} = splitPhone(phone, '');
  const groups = rest.length > 7 ? [rest.slice(0, -7), rest.slice(-7, -4), rest.slice(-4)] : [rest.slice(0, -4), rest.slice(-4)];
  return ['+' + callingCode(country), ...groups].filter(Boolean).join(' ');
}

/* ---- Usernames -------------------------------------------------------------------------------- */

const SITES: Record<Handle, {hosts: readonly string[]; rule: RegExp}> = {
  messenger: {hosts: ['m.me', 'messenger.com', 'facebook.com', 'fb.com'], rule: /^[A-Za-z0-9.]{1,50}$/},
  instagram: {hosts: ['instagram.com', 'ig.me'], rule: /^[A-Za-z0-9._]{1,30}$/},
  telegram: {hosts: ['t.me', 'telegram.me'], rule: /^[A-Za-z][A-Za-z0-9_]{3,31}$/},
};

/** A username, also from a pasted profile link. Empty stays empty, and null is no name that the app allows. */
export function readUsername(app: Handle, typed: string): string | null {
  const {hosts, rule} = SITES[app];
  let text = typed.trim().replace(/^https?:\/\//i, '').replace(/^(www|web|m)\.(?=[^/]*\.)/i, '');
  const host = hosts.find(name => text.toLowerCase().startsWith(name + '/'));
  if (host) {
    text = text.slice(host.length + 1);
    // A chat link has a short part before the name, and an old profile has only a number.
    text = /^profile\.php\?(?:.*&)?id=(\d+)/.exec(text)?.[1] ?? text.replace(/^[tm]\//, '').replace(/[/?#].*$/s, '');
  }
  const name = text.replace(/^@/, '');
  return name === '' || rule.test(name) ? name : null;
}
