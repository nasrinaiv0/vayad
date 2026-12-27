import {useId, useState} from 'react';
import {SwitchRow} from '../../components/ui/primitives';
import {useToast} from '../../components/ui/Toast';
import {formatDate, formatDateAs} from '../../lib/format';
import {language, t} from '../../lib/i18n';
import {changeLanguage, OFFERED, offeredCodes} from '../../lib/i18n/load';
import {currencyName} from '../../lib/localNames';
import {usePreferences} from '../../lib/preferences';
import {suggestionFor} from './countryFit';

const SAMPLE = '2026-12-31';

/** What Vayad would set for a country. One button sets it, and without it nothing changes. */
export function CountrySuggestion({country, onUsed}: {country: string; onUsed: () => void}) {
  const [prefs, setPref] = usePreferences();
  const show = useToast();
  const title = useId();
  const suggestion = suggestionFor(country, language().code, offeredCodes);
  const speaks = OFFERED.find(({code}) => code === suggestion?.language);
  // Someone who lives there and reads English keeps English, unless their device speaks the language too.
  const [switches, setSwitches] = useState(() => navigator.languages.some(tag => speaks && tag.split('-')[0] === speaks.code.split('-')[0]));
  if (!suggestion) return null;
  const {currency, dates} = suggestion;
  const newCurrency = currency !== null && currency !== prefs.homeCurrency, newDates = formatDateAs(SAMPLE, dates) !== formatDate(SAMPLE);
  if (!newCurrency && !newDates && !speaks) return null;

  async function use() {
    if (newCurrency) setPref('homeCurrency', currency);
    if (newDates) setPref('dateFormat', dates);
    if (speaks && switches && !await changeLanguage(speaks.code)) {
      show(t('The language didn’t load. Check your connection and try again.'), 'error');
      return;
    }
    show(newCurrency ? t('Saved. New invoices start in {currency}.', {currency}) : t('Saved.'));
    onUsed();
  }
  return <section className="country-suggestion" aria-labelledby={title}>
    <h3 id={title}>{t('Suggested for this country')}</h3>
    <dl className="facts">
      {currency && <div><dt>{t('Home currency')}</dt><dd>{currency} · {currencyName(currency)}</dd></div>}
      <div><dt>{t('Dates')}</dt><dd>{formatDateAs(SAMPLE, dates)}</dd></div>
    </dl>
    {speaks && <SwitchRow label={t('Show Vayad in {language}', {language: speaks.name})} checked={switches} onChange={setSwitches}/>}
    <button type="button" className="button primary" onClick={() => void use()}>{t('Use these')}</button>
  </section>;
}
