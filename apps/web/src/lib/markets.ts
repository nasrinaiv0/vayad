import catalog from '../../../../contracts/markets/catalog.json' with {type: 'json'};

export const countries = catalog.countries;
export const languages = catalog.languages;
export const currencies = catalog.currencies;
const currencyByCode = new Map(currencies.map(choice => [choice.code, choice]));
const countryCodes = new Set(countries.map(choice => choice.code));
const languageCodes = new Set(languages.map(choice => choice.code));

export const isCountry = (value: unknown): value is string => typeof value === 'string' && countryCodes.has(value);
export const isLanguage = (value: unknown): value is string => typeof value === 'string' && languageCodes.has(value);
export const currencyDigits = (code: string): number | null => currencyByCode.get(code)?.minor_units ?? null;
export const isDraftCurrency = (value: unknown): value is string => typeof value === 'string' && currencyDigits(value) !== null;
export const LEGACY_DRAFT_CURRENCIES = ['PHP', 'USD', 'EUR'] as const;
export const isLegacyCurrency = (value: unknown): value is typeof LEGACY_DRAFT_CURRENCIES[number] =>
  LEGACY_DRAFT_CURRENCIES.some(code => code === value);
