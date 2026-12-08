import {useId, useState} from 'react';
import {SearchField} from '../../components/ui/primitives';
import {countries, currencies, languages} from '../../lib/markets';
import {usePreferences} from '../../lib/preferences';

const choices = {country: countries, language: languages, homeCurrency: currencies};
const labels = {country: 'Country or territory', language: 'Formatting language', homeCurrency: 'Home currency'};
const descriptions = {
  country: 'Used with your formatting language on this browser. Tax invoicing and payments have separate market requirements.',
  language: 'Dates and numbers use your preferred language when supported by this browser. Vayad’s interface is currently in English.',
  homeCurrency: 'Used for new drafts. Currency formats and calculations follow ISO minor units. Payments and tax invoicing require separate approval.',
};

export function MarketPreferences({field}: {field: keyof typeof choices}) {
  const [prefs, setPref] = usePreferences();
  const [query, setQuery] = useState('');
  const descriptionId = useId();
  const label = labels[field];
  const items = choices[field];
  const selected = items.find(item => item.code === prefs[field]);
  const term = query.trim().toLowerCase();
  const matches = items.filter(item => (item.name + ' ' + item.code).toLowerCase().includes(term));
  const options = selected && !matches.includes(selected) ? [selected, ...matches] : matches;
  return <section className="card panel-card market-preferences">
    <SearchField label={`Search ${label.toLowerCase()}`} placeholder={`Search by name or code…`} value={query} onChange={setQuery}/>
    <label className="field">
      <span>{label}</span>
      <select aria-describedby={descriptionId} value={prefs[field]} onChange={event => setPref(field, event.target.value)}>
        {options.map(item => {
          const unavailable = 'minor_units' in item && item.minor_units === null;
          return <option key={item.code} value={item.code} disabled={unavailable}>
            {item.name} ({item.code}){unavailable ? ' · Unavailable for drafts' : ''}
          </option>;
        })}
      </select>
    </label>
    {matches.length === 0 && <p role="status" className="fine-print">No matches.</p>}
    <p id={descriptionId} className="fine-print">{descriptions[field]}</p>
  </section>;
}
