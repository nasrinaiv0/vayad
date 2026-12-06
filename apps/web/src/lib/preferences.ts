import {useCallback, useLayoutEffect, useSyncExternalStore} from 'react';

/* Device-local display preferences. Nothing here is sent to a server. */

export type Theme = 'system' | 'light' | 'dark';
export type TextSize = 'default' | 'large' | 'larger';
export type HomeCurrency = 'PHP' | 'USD' | 'EUR';
export type Corners = 'default' | 'squircle';

export interface Preferences {
  theme: Theme;
  textSize: TextSize;
  glass: boolean;
  homeCurrency: HomeCurrency;
  paymentTermsDays: 7 | 14 | 30 | 60;
  inAppAlerts: boolean;
  showOutstanding: boolean;
  corners: Corners;
}

const DEFAULTS: Preferences = {theme: 'system', textSize: 'default', glass: true, homeCurrency: 'PHP', paymentTermsDays: 30, inAppAlerts: true, showOutstanding: true, corners: 'default'};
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
        if (typeof s.glass === 'boolean') result.glass = s.glass;
        if (s.homeCurrency === 'USD' || s.homeCurrency === 'EUR' || s.homeCurrency === 'PHP') result.homeCurrency = s.homeCurrency;
        if (s.paymentTermsDays === 7 || s.paymentTermsDays === 14 || s.paymentTermsDays === 30 || s.paymentTermsDays === 60) result.paymentTermsDays = s.paymentTermsDays;
        if (typeof s.inAppAlerts === 'boolean') result.inAppAlerts = s.inAppAlerts;
        if (typeof s.showOutstanding === 'boolean') result.showOutstanding = s.showOutstanding;
        if (s.corners === 'squircle' || s.corners === 'default') result.corners = s.corners;
      }
    }
  } catch { /* Storage can be unavailable in private sessions: defaults apply. */ }
  return result;
}

let snapshot = read();

export function setPreference<K extends keyof Preferences>(key: K, value: Preferences[K]): void {
  snapshot = {...snapshot, [key]: value};
  try {
    if (key === 'theme') localStorage.setItem(THEME_KEY, String(value));
    const {theme: _theme, ...rest} = snapshot;
    localStorage.setItem(KEY, JSON.stringify(rest));
  } catch { /* The preference still applies for this visit. */ }
  listeners.forEach(fn => fn());
}

export function resetPreferences(): void {
  try {
    localStorage.removeItem(KEY);
    localStorage.removeItem(THEME_KEY);
  } catch { /* ignore */ }
  snapshot = {...DEFAULTS};
  listeners.forEach(fn => fn());
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function usePreferences(): [Preferences, typeof setPreference] {
  const value = useSyncExternalStore(subscribe, () => snapshot, () => DEFAULTS);
  return [value, useCallback(setPreference, [])];
}

/** Applies theme, text size and glass preferences to the document root. */
export function useApplyPreferences(): void {
  const [prefs] = usePreferences();
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = prefs.theme;
    root.dataset.textSize = prefs.textSize;
    root.dataset.glass = prefs.glass ? 'on' : 'off';
    root.dataset.corners = prefs.corners;
  }, [prefs.theme, prefs.textSize, prefs.glass, prefs.corners]);
}
