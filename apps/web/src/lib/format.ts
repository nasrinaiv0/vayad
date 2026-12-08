/* Presentation-only formatting. Amounts arrive from the API as decimal strings or integer
   minor units; they are formatted with string arithmetic so no float rounding can occur. */

const SYMBOL: Readonly<Record<string, string>> = {PHP: '₱', USD: '$', EUR: '€', JPY: '¥'};
const DIGITS: Record<string, number> = {PHP: 2, USD: 2, EUR: 2, JPY: 0};

/** Records ISO 4217 precision from the server catalog so every priced currency displays exactly. */
export function registerCurrencyDigits(entries: ReadonlyArray<{code: string; minor_units: number | null}>): void {
  for (const {code, minor_units: digits} of entries) if (digits !== null && /^[A-Z]{3}$/.test(code)) DIGITS[code] = digits;
}

function group(whole: string): string {
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function symbolFor(currency: string): string {
  return SYMBOL[currency] ?? currency + ' ';
}

/** "12096.03" -> "₱12,096.03". Accepts an optional leading minus sign. */
export function formatDecimal(currency: string, value: string): string {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value);
  if (!match) return value;
  const [, sign = '', whole = '0', fraction = ''] = match;
  // Unknown precision: show the server's digits as returned rather than guess.
  const digits = DIGITS[currency] ?? fraction.length;
  const cents = digits ? '.' + fraction.padEnd(digits, '0').slice(0, digits) : '';
  return sign + symbolFor(currency) + group(whole.replace(/^0+(?=\d)/, '')) + cents;
}

/** Integer minor units -> exact decimal string ("1209603" PHP -> "12096.03"), no float maths. */
export function minorToDecimal(currency: string, minor: number): string {
  const digits = DIGITS[currency] ?? 2;
  const sign = minor < 0 ? '-' : '';
  const raw = Math.abs(Math.trunc(minor)).toString().padStart(digits + 1, '0');
  return digits ? sign + raw.slice(0, -digits) + '.' + raw.slice(-digits) : sign + raw;
}

/** "15000.00" -> "15,000.00" (no currency symbol). */
export function groupDecimal(value: string): string {
  const [whole = '0', fraction] = value.replace(/^-/, '').split('.');
  return (value.startsWith('-') ? '-' : '') + group(whole) + (fraction !== undefined ? '.' + fraction : '');
}

/** Integer minor units -> "₱12,500" (whole) or "₱12,500.00" (cents: true). */
export function formatMinor(currency: string, minor: number, options: {cents?: boolean} = {}): string {
  const digits = DIGITS[currency] ?? 2;
  const sign = minor < 0 ? '-' : '';
  const abs = Math.abs(Math.trunc(minor));
  const scale = 10 ** digits;
  const whole = Math.trunc(abs / scale).toString();
  const fraction = (abs % scale).toString().padStart(digits, '0');
  const showCents = digits > 0 && (options.cents === true || (options.cents !== false && fraction !== '0'.repeat(digits)));
  return sign + symbolFor(currency) + group(whole) + (showCents ? '.' + fraction : '');
}

/** Short axis label: 1,850,000 minor PHP -> "₱18.5K". */
export function formatCompact(currency: string, minor: number): string {
  const major = minor / 10 ** (DIGITS[currency] ?? 2);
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

const dateOnly = new Intl.DateTimeFormat('en-US', {day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC'});
const dateShort = new Intl.DateTimeFormat('en-US', {day: 'numeric', month: 'short', timeZone: 'UTC'});
const monthName = new Intl.DateTimeFormat('en-US', {month: 'short', timeZone: 'UTC'});

/** Calendar date "2026-12-06" -> "Dec 6, 2026" without timezone drift. */
export function formatDate(iso: string, style: 'long' | 'short' = 'long'): string {
  const value = new Date(iso.slice(0, 10) + 'T00:00:00Z');
  if (Number.isNaN(value.getTime())) return iso;
  return (style === 'long' ? dateOnly : dateShort).format(value);
}

export function formatMonth(yyyyMm: string): string {
  const value = new Date(yyyyMm + '-01T00:00:00Z');
  return Number.isNaN(value.getTime()) ? yyyyMm : monthName.format(value);
}

/** Aware ISO instant rendered in a named IANA zone, e.g. "Thu 17 Jan, 09:00". */
export function formatInstant(iso: string, timeZone: string): string {
  const value = new Date(iso);
  if (Number.isNaN(value.getTime())) return iso;
  return new Intl.DateTimeFormat('en-GB', {weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone}).format(value);
}

export function formatToday(iso: string, timeZone: string): string {
  const value = new Date(iso);
  if (Number.isNaN(value.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', {weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone}).format(value);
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
