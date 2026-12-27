import {useCallback, useLayoutEffect, useSyncExternalStore} from 'react';
import {language} from './i18n';
import {BORROWED} from './i18n/languages';
import {isCountry, isDraftCurrency, isLanguage} from './markets';

/* Device-local display preferences. Nothing here is sent to a server. */

export type Theme = 'system' | 'light' | 'dark';
export type TextSize = 'default' | 'large' | 'larger';
export type HomeCurrency = string;
export type Corners = 'default' | 'squircle';
export type InvoiceRange = 'all' | '30' | '90';
/** 'nunito' is Vayad's default typeface; 'system' uses the device font. */
export type DisplayFont = 'nunito' | 'system';
export type Density = 'comfortable' | 'compact';
/** 'auto' follows the formatting language; the others fix the order of day, month and year. */
export type DateFormat = 'auto' | 'dmy' | 'mdy' | 'ymd';
export const PAYMENT_TERMS = [7, 14, 30, 60] as const;

export interface Preferences {
  theme: Theme;
  textSize: TextSize;
  font: DisplayFont;
  glass: boolean;
  /** How much shows through liquid glass, 0 (frosted) to 100 (clear). */
  glassClarity: number;
  homeCurrency: HomeCurrency;
  country: string;
  /** The last countries someone chose, for the top of the list. */
  recentCountries: readonly string[];
  /** Whose dates and digits are used. 'app' follows the language of the app. */
  formatLanguage: string;
  paymentTermsDays: typeof PAYMENT_TERMS[number];
  invoiceRange: InvoiceRange;
  inAppAlerts: boolean;
  paymentReminders: boolean;
  showOutstanding: boolean;
  /** Home follow-ups list overdue invoices. */
  overdueAlerts: boolean;
  density: Density;
  dateFormat: DateFormat;
  corners: Corners;
  /** Startup animation when Vayad opens (once per browser session). */
  intro: boolean;
  reduceMotion: boolean;
  /** Soft interface sounds (onboarding, celebrations). Synthesised on the device; nothing is downloaded. */
  sounds: boolean;
}

const DEFAULTS: Preferences = {theme: 'system', textSize: 'default', font: 'nunito', glass: true, glassClarity: 50, homeCurrency: 'PHP', country: 'PH', recentCountries: [], formatLanguage: 'app', paymentTermsDays: 30, invoiceRange: 'all', inAppAlerts: true, paymentReminders: true, showOutstanding: true, overdueAlerts: true, density: 'comfortable', dateFormat: 'auto', corners: 'default', intro: true, reduceMotion:false, sounds: true};
export const PREFERENCE_DEFAULTS: Readonly<Preferences> = DEFAULTS;
const THEME_KEY = 'vayad.appearance'; // kept from the previous release so saved themes survive
const KEY = 'vayad.preferences';
const listeners = new Set<() => void>();

function read(): Preferences {
  const result = {...DEFAULTS};
  try {
    const theme = localStorage.getItem(THEME_KEY);
    if (theme === 'light' || theme === 'dark') result.theme = theme;
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const stored: unknown = JSON.parse(raw);
      if (stored && typeof stored === 'object') {
        const s = stored as Partial<Record<keyof Preferences, unknown>>;
        if (s.textSize === 'large' || s.textSize === 'larger' || s.textSize === 'default') result.textSize = s.textSize;
        // 'geist' was the previous default's stored value; it now means the default typeface.
        if (s.font === 'nunito' || s.font === 'geist') result.font = 'nunito';
        else if (s.font === 'system') result.font = 'system';
        if (typeof s.glass === 'boolean') result.glass = s.glass;
        if (typeof s.glassClarity === 'number' && Number.isFinite(s.glassClarity)) result.glassClarity = Math.min(100, Math.max(0, Math.round(s.glassClarity)));
        if (isDraftCurrency(s.homeCurrency)) result.homeCurrency = s.homeCurrency;
        if (isCountry(s.country)) result.country = s.country;
        if (Array.isArray(s.recentCountries)) result.recentCountries = s.recentCountries.filter(isCountry).slice(0, 4);
        if (s.formatLanguage === 'app' || isLanguage(s.formatLanguage)) result.formatLanguage = s.formatLanguage;
        // Its earlier name. English was only what everyone started with, so it becomes "follow the app".
        else if ('language' in s && isLanguage(s.language) && s.language !== 'en') result.formatLanguage = s.language;
        if (s.paymentTermsDays === 7 || s.paymentTermsDays === 14 || s.paymentTermsDays === 30 || s.paymentTermsDays === 60) result.paymentTermsDays = s.paymentTermsDays;
        if (s.invoiceRange === 'all' || s.invoiceRange === '30' || s.invoiceRange === '90') result.invoiceRange = s.invoiceRange;
        if (typeof s.inAppAlerts === 'boolean') result.inAppAlerts = s.inAppAlerts;
        if (typeof s.paymentReminders === 'boolean') result.paymentReminders = s.paymentReminders;
        if (typeof s.showOutstanding === 'boolean') result.showOutstanding = s.showOutstanding;
        if (typeof s.overdueAlerts === 'boolean') result.overdueAlerts = s.overdueAlerts;
        if (s.density === 'compact' || s.density === 'comfortable') result.density = s.density;
        if (s.dateFormat === 'auto' || s.dateFormat === 'dmy' || s.dateFormat === 'mdy' || s.dateFormat === 'ymd') result.dateFormat = s.dateFormat;
        if (s.corners === 'squircle' || s.corners === 'default') result.corners = s.corners;
        if (typeof s.intro === 'boolean') result.intro = s.intro;
        if (typeof s.reduceMotion === 'boolean') result.reduceMotion = s.reduceMotion;
        if (typeof s.sounds === 'boolean') result.sounds = s.sounds;
      }
    }
  } catch { /* Storage can be unavailable in private sessions: defaults apply. */ }
  return result;
}

let snapshot = read();

const locales = new Map<string, string>();
/** The language of dates and digits, with the habits of the chosen country: English in Japan writes a date the Japanese way round. */
export function displayLocale(): string {
  const words = snapshot.formatLanguage === 'app' ? language().code : snapshot.formatLanguage, {country} = snapshot;
  if (words === 'en' && country === 'PH') return 'en-US';
  const key = words + ' ' + country, known = locales.get(key);
  if (known) return known;
  const spoken = [words, ...BORROWED[words] ?? []];
  const found = Intl.DateTimeFormat.supportedLocalesOf([...spoken.map(code => new Intl.Locale(code, {region: country}).toString()), ...spoken, 'en-US'])[0] ?? 'en-US';
  locales.set(key, found);
  return found;
}

export function displayDateFormat(): DateFormat {
  return snapshot.dateFormat;
}

export function setPreference<K extends keyof Preferences>(key: K, value: Preferences[K]): void {
  snapshot = {...snapshot, [key]: value};
  try {
    if (key === 'theme') localStorage.setItem(THEME_KEY, String(value));
    const {theme: _theme, ...rest} = snapshot;
    localStorage.setItem(KEY, JSON.stringify(rest));
  } catch { /* The preference still applies for this visit. */ }
  listeners.forEach(fn => fn());
}

export function resetPreferences(): Preferences {
  try {
    localStorage.removeItem(KEY);
    localStorage.removeItem(THEME_KEY);
  } catch { /* ignore */ }
  snapshot = {...DEFAULTS};
  listeners.forEach(fn => fn());
  return snapshot;
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function usePreferences(): [Preferences, typeof setPreference] {
  const value = useSyncExternalStore(subscribe, () => snapshot, () => DEFAULTS);
  return [value, useCallback(setPreference, [])];
}

/* Safari has no prefers-reduced-transparency, and skips any style wrapped in it: iPhones then lost the glass
   entirely. So the question is asked here, where an unknown answer means "not reduced", and the stylesheets
   only read data-glass. On iPhone, Settings > Liquid Glass is the way to turn it off. */
const LESS_TRANSPARENCY = '(prefers-reduced-transparency: reduce), (forced-colors: active)';
function watchTransparency(changed: () => void) {
  const query = matchMedia(LESS_TRANSPARENCY);
  query.addEventListener('change', changed);
  return () => query.removeEventListener('change', changed);
}
/** Whether this person wants see-through surfaces: their Vayad setting, unless the device asks for less. */
export function useGlassAllowed(): boolean {
  const [{glass}] = usePreferences();
  const less = useSyncExternalStore(watchTransparency, () => matchMedia(LESS_TRANSPARENCY).matches, () => false);
  return glass && !less;
}

/** Applies theme, text size and glass preferences to the document root. */
export function useApplyPreferences(): void {
  const [prefs] = usePreferences();
  const glass = useGlassAllowed();
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = prefs.theme;
    root.dataset.textSize = prefs.textSize;
    root.dataset.font = prefs.font;
    root.dataset.glass = glass ? 'on' : 'off';
    root.dataset.motion = prefs.reduceMotion ? 'reduce' : 'system';
    root.dataset.corners = prefs.corners;
    root.dataset.density = prefs.density;
  }, [prefs.theme, prefs.textSize, prefs.font, glass, prefs.corners, prefs.reduceMotion, prefs.density]);
}
