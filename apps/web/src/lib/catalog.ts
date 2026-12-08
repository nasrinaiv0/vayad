import {useCallback, useEffect, useState} from 'react';
import type {components} from '../schema';
import {getJson, isObject} from './api';
import {registerCurrencyDigits} from './format';

/* Country, language and currency choices from the service (GET /api/v1/settings/catalog). These are
   preferences and pricing precision only: release eligibility stays with /settings/markets. */

export type SettingsCatalog = components['schemas']['SettingsCatalog'];
export type CurrencyChoice = components['schemas']['CurrencyChoice'];
export type LocaleChoice = components['schemas']['LocaleChoice'];

const isLocale = (pattern: RegExp) => (v: unknown): v is LocaleChoice =>
  isObject(v) && typeof v.code === 'string' && pattern.test(v.code) && typeof v.name === 'string' && v.name.length > 0;

function isCurrencyChoice(v: unknown): v is CurrencyChoice {
  return isObject(v) && typeof v.code === 'string' && /^[A-Z]{3}$/.test(v.code) && typeof v.name === 'string' &&
    (v.minor_units === null || (typeof v.minor_units === 'number' && [0, 1, 2, 3, 4].includes(v.minor_units))) &&
    typeof v.draft_calculation === 'boolean' && typeof v.complete_draft_storage === 'boolean' &&
    // A currency without precision can never be priced.
    !(v.minor_units === null && v.draft_calculation);
}

export function isSettingsCatalog(v: unknown): v is SettingsCatalog {
  return isObject(v) && typeof v.currency_list_published === 'string' &&
    Array.isArray(v.countries) && v.countries.every(isLocale(/^[A-Z]{2}$/)) &&
    Array.isArray(v.languages) && v.languages.every(isLocale(/^[a-z]{2}$/)) &&
    Array.isArray(v.currencies) && v.currencies.every(isCurrencyChoice) &&
    Array.isArray(v.ui_translation_languages) && v.ui_translation_languages.every(code => code === 'en');
}

let cached: Promise<SettingsCatalog> | null = null;

/** One request per visit; a failure is not cached so Retry asks again. */
export function loadCatalog(): Promise<SettingsCatalog> {
  cached ??= getJson('/api/v1/settings/catalog', isSettingsCatalog).then(catalog => {
    registerCurrencyDigits(catalog.currencies);
    return catalog;
  }).catch((error: unknown) => { cached = null; throw error; });
  return cached;
}

export type CatalogState = {status: 'loading'} | {status: 'error'} | {status: 'ready'; catalog: SettingsCatalog};

export function useSettingsCatalog(): {state: CatalogState; retry: () => void} {
  const [state, setState] = useState<CatalogState>({status: 'loading'});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setState({status: 'loading'});
    loadCatalog().then(catalog => { if (live) setState({status: 'ready', catalog}); }, () => { if (live) setState({status: 'error'}); });
    return () => { live = false; };
  }, [attempt]);
  return {state, retry: useCallback(() => setAttempt(n => n + 1), [])};
}

/** Currencies a complete draft can be priced and stored in. */
export const priceable = (c: CurrencyChoice) => c.draft_calculation && c.minor_units !== null;
