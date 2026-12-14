import {SearchPicker, type PickerOption} from '../../components/ui/SearchPicker';
import {countries, currencies, languages} from '../../lib/markets';
import {usePreferences} from '../../lib/preferences';

const labels = {country: 'Country or territory', language: 'Formatting language', homeCurrency: 'Home currency'};
const placeholders = {country: 'Search country or code', language: 'Search language or code', homeCurrency: 'Search currency or code'};
const descriptions = {
  country: 'Used with your formatting language on this browser. Tax invoicing and payments have separate market requirements.',
  language: 'Dates and numbers use your preferred language when supported by this browser. Vayad’s interface is currently in English.',
  homeCurrency: 'Used for new drafts. Currency formats and calculations follow ISO minor units. Payments and tax invoicing require separate approval.',
};

/** One field per preference that opens a searchable list: codes are stored, names are shown. */
const optionsFor = {
  country: (): PickerOption[] => countries.map(c => ({code: c.code, name: c.name})),
  language: (): PickerOption[] => languages.map(l => ({code: l.code, name: l.name})),
  homeCurrency: (): PickerOption[] => currencies.map(c => ({code: c.code, name: c.name,
    ...(c.minor_units === null ? {disabled: true, note: 'Unavailable for drafts'} : {})})),
};

export function MarketPreferences({field}: {field: keyof typeof labels}) {
  const [prefs, setPref] = usePreferences();
  return <section className="card panel-card market-preferences">
    <SearchPicker label={labels[field]} value={prefs[field]} options={optionsFor[field]()} placeholder={placeholders[field]}
      onChange={code => setPref(field, code)} hint={descriptions[field]}/>
  </section>;
}
