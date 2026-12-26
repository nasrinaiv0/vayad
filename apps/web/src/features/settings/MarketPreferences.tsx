import {SearchPicker, type PickerOption} from '../../components/ui/SearchPicker';
import {countries, currencies, languages} from '../../lib/markets';
import {usePreferences} from '../../lib/preferences';

const labels = {country: 'Country or territory', language: 'Formatting language', homeCurrency: 'Home currency'};
const placeholders = {country: 'Search country or code', language: 'Search language or code', homeCurrency: 'Search currency or code'};
const descriptions = {
  country: 'Sets the formats of your region. It does not collect payments or register invoices.',
  language: 'Changes how dates and numbers look. Menus stay in English.',
  homeCurrency: 'New invoices start in this currency. Saved ones keep theirs.',
};

/** One field per preference that opens a searchable list: codes are stored, names are shown. */
const optionsFor = {
  country: (): PickerOption[] => countries.map(c => ({code: c.code, name: c.name})),
  language: (): PickerOption[] => languages.map(l => ({code: l.code, name: l.name})),
  homeCurrency: (): PickerOption[] => currencies.map(c => ({code: c.code, name: c.name,
    ...(c.minor_units === null ? {disabled: true, note: 'Not available for invoices'} : {})})),
};

export function MarketPreferences({field}: {field: keyof typeof labels}) {
  const [prefs, setPref] = usePreferences();
  return <section className="card panel-card market-preferences">
    <SearchPicker label={labels[field]} value={prefs[field]} options={optionsFor[field]()} placeholder={placeholders[field]}
      onChange={code => setPref(field, code)} hint={descriptions[field]}/>
  </section>;
}
