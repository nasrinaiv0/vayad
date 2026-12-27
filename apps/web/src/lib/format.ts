/* Presentation-only formatting. Amounts arrive from the API as decimal strings or integer
   minor units; they are formatted with string arithmetic so no float rounding can occur. */

import {currencyDigits} from './markets';
import {displayDateFormat, displayLocale, type DateFormat} from './preferences';

const SYMBOL: Readonly<Record<string, string>> = {PHP: '₱', USD: '$', EUR: '€', JPY: '¥'};
const digitsFor = (currency: string) => currencyDigits(currency) ?? 2;
const numbers = new Map<string, Intl.NumberFormat>();
function numberFormat(): Intl.NumberFormat {
  const locale = displayLocale();
  const existing = numbers.get(locale);
  if (existing) return existing;
  const formatter = new Intl.NumberFormat(locale);
  numbers.set(locale, formatter);
  return formatter;
}

function group(whole: string): string {
  return /^\d+$/.test(whole) ? numberFormat().format(BigInt(whole)) : whole;
}

function decimalPart(fraction: string): string {
  const formatter = numberFormat();
  const separator = formatter.formatToParts(1.1).find(part => part.type === 'decimal')?.value ?? '.';
  return separator + fraction.replace(/[0-9]/g, digit => formatter.format(Number(digit)));
}

export function symbolFor(currency: string): string {
  return SYMBOL[currency] ?? currency + ' ';
}

/** "12096.03" -> "₱12,096.03". Accepts an optional leading minus sign. */
export function formatDecimal(currency: string, value: string): string {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value);
  if (!match) return value;
  const [, sign = '', whole = '0', fraction = ''] = match;
  const digits = digitsFor(currency);
  const cents = digits || fraction ? decimalPart(fraction.padEnd(digits, '0')) : '';
  return sign + symbolFor(currency) + group(whole.replace(/^0+(?=\d)/, '')) + cents;
}

/** Facts on one line with dots between them. A dot stays with the word before it, so no line starts with one. */
export const dotted = (...facts: ReadonlyArray<string | false | null | undefined>) => facts.filter(Boolean).join('\u00a0· ');

/** "₱128,500.00" still fits beside a name on the narrowest phone. */
const LONG_AMOUNT = 11;
/** The `data-long` mark of a list row: its amount needs a line of its own on a phone. */
export const longAmount = (amount: string | null | undefined) => (amount?.length ?? 0) > LONG_AMOUNT ? '' : undefined;

/** Integer minor units -> exact decimal string ("1209603" PHP -> "12096.03"), no float maths. */
export function minorToDecimal(currency: string, minor: number): string {
  const digits = digitsFor(currency);
  const sign = minor < 0 ? '-' : '';
  const raw = Math.abs(Math.trunc(minor)).toString().padStart(digits + 1, '0');
  return digits ? sign + raw.slice(0, -digits) + '.' + raw.slice(-digits) : sign + raw;
}

/** "15000.00" -> "15,000.00" (no currency symbol). */
export function groupDecimal(value: string): string {
  const [whole = '0', fraction] = value.replace(/^-/, '').split('.');
  return (value.startsWith('-') ? '-' : '') + group(whole) + (fraction !== undefined ? decimalPart(fraction) : '');
}

/** Integer minor units -> "₱12,500" (whole) or "₱12,500.00" (cents: true). */
export function formatMinor(currency: string, minor: number, options: {cents?: boolean} = {}): string {
  const digits = digitsFor(currency);
  const sign = minor < 0 ? '-' : '';
  const abs = Math.abs(Math.trunc(minor));
  const scale = 10 ** digits;
  const whole = Math.trunc(abs / scale).toString();
  const fraction = (abs % scale).toString().padStart(digits, '0');
  const showCents = digits > 0 && (options.cents === true || (options.cents !== false && fraction !== '0'.repeat(digits)));
  return sign + symbolFor(currency) + group(whole) + (showCents ? decimalPart(fraction) : '');
}

/** Short axis label: 1,850,000 minor PHP -> "₱18.5K". Other languages count in their own steps, like 万 for ten thousand. */
export function formatCompact(currency: string, minor: number): string {
  const major = minor / 10 ** (digitsFor(currency)), locale = displayLocale();
  if (!locale.startsWith('en')) return symbolFor(currency) + new Intl.NumberFormat(locale, {notation: 'compact', maximumFractionDigits: 1}).format(major);
  const units: Array<[number, string]> = [[1e9, 'B'], [1e6, 'M'], [1e3, 'K']];
  for (const [size, suffix] of units) {
    if (Math.abs(major) >= size) {
      return symbolFor(currency) + (major / size).toFixed(major / size >= 100 ? 0 : 1).replace(/\.0$/, '') + suffix;
    }
  }
  return symbolFor(currency) + Math.round(major).toString();
}

/** Basis points -> "+18.4%". */
export function formatBasisPoints(bp: number): string {
  const sign = bp > 0 ? '+' : bp < 0 ? '−' : '';
  return sign + (Math.abs(bp) / 100).toFixed(1) + '%';
}

const dates = new Map<string, Intl.DateTimeFormat>();
function dateFormat(style: 'long' | 'short' | 'month'): Intl.DateTimeFormat {
  const locale = displayLocale();
  const key = locale + ':' + style;
  const existing = dates.get(key);
  if (existing) return existing;
  const formatter = new Intl.DateTimeFormat(locale, {
    month: 'short', calendar: 'gregory', timeZone: 'UTC',
    ...(style !== 'month' ? {day: 'numeric'} : {}),
    ...(style === 'long' ? {year: 'numeric'} : {}),
  });
  dates.set(key, formatter);
  return formatter;
}

/** Calendar date "2026-12-06" -> "Dec 6, 2026" without timezone drift. */
export function formatDate(iso: string, style: 'long' | 'short' = 'long'): string {
  const value = new Date(iso.slice(0, 10) + 'T00:00:00Z');
  if (Number.isNaN(value.getTime())) return iso;
  return orderedDate(value, style) ?? dateFormat(style).format(value);
}

/** The same date in another order, to show what a choice would do. */
export function formatDateAs(iso: string, order: DateFormat): string {
  const value = new Date(iso.slice(0, 10) + 'T00:00:00Z');
  if (Number.isNaN(value.getTime())) return iso;
  return orderedDate(value, 'long', order) ?? dateFormat('long').format(value);
}

/** An explicit day/month/year order; null when the formatting language decides. */
function orderedDate(value: Date, style: 'long' | 'short', order = displayDateFormat()): string | null {
  if (order === 'auto') return null;
  const day = String(value.getUTCDate());
  const year = String(value.getUTCFullYear());
  if (order === 'ymd') {
    const numeric = String(value.getUTCMonth() + 1).padStart(2, '0') + '-' + day.padStart(2, '0');
    return style === 'long' ? year + '-' + numeric : numeric;
  }
  const month = dateFormat('month').format(value);
  if (order === 'dmy') return style === 'long' ? `${day} ${month} ${year}` : `${day} ${month}`;
  return style === 'long' ? `${month} ${day}, ${year}` : `${month} ${day}`;
}

export function formatMonth(yyyyMm: string): string {
  const value = new Date(yyyyMm + '-01T00:00:00Z');
  return Number.isNaN(value.getTime()) ? yyyyMm : dateFormat('month').format(value);
}

/** English keeps the day before the month and a 24-hour clock here. Every other language brings its own order. */
function instantLocale(): string {
  const locale = displayLocale();
  return locale.startsWith('en') ? 'en-GB' : locale;
}

/** Aware ISO instant rendered in a named IANA zone, e.g. "Thu 17 Jan, 09:00". */
export function formatInstant(iso: string, timeZone: string): string {
  const value = new Date(iso);
  if (Number.isNaN(value.getTime())) return iso;
  return new Intl.DateTimeFormat(instantLocale(), {weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', calendar: 'gregory', timeZone}).format(value);
}

/** The same instant in pieces, for layouts that place the day and the time apart. */
export function instantParts(iso: string, timeZone: string): {date: string; day: string; month: string; weekday: string; time: string} {
  const value = new Date(iso);
  if (Number.isNaN(value.getTime())) return {date: iso.slice(0, 10), day: iso.slice(8, 10), month: '', weekday: '', time: iso.slice(11, 16)};
  const parts = new Map(new Intl.DateTimeFormat(instantLocale(), {weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
    hourCycle: 'h23', calendar: 'gregory', timeZone}).formatToParts(value).map(part => [part.type, part.value]));
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.get(type) ?? '';
  return {date: new Intl.DateTimeFormat('en-CA', {timeZone, year: 'numeric', month: '2-digit', day: '2-digit'}).format(value),
    day: get('day'), month: get('month'), weekday: get('weekday'), time: get('hour') + ':' + get('minute')};
}

export function formatToday(iso: string, timeZone: string): string {
  const value = new Date(iso);
  if (Number.isNaN(value.getTime())) return '';
  return new Intl.DateTimeFormat(instantLocale(), {weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', calendar: 'gregory', timeZone}).format(value);
}

export function initials(name: string): string {
  return Array.from(name.trim())[0]?.toLocaleUpperCase() ?? '?';
}

/** Deterministic, muted hue per name so avatars are stable but never carry meaning alone. */
export function avatarHue(name: string): number {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) % 360;
  return hash;
}

/**
 * Activity text as shown to people. The sample engine names its test adapter "fake"; that is an
 * internal identifier, so it reads as "the sample email service" here (the wording itself comes from the API).
 */
export function activityText(summary: string): string {
  return summary.replace(/\baccepted by fake\b/g, 'accepted by the sample email service');
}

/** The person's own calendar day: "overdue" follows it. */
export function localToday(now = new Date()): string {
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}
