import {useMemo} from 'react';
import {SearchPicker, type PickerOption} from '../../components/ui/SearchPicker';
import {t} from '../../lib/i18n';
import {currencyNames} from '../../lib/localNames';
import {currencyDigits} from '../../lib/markets';
import {usePreferences} from '../../lib/preferences';
import {regionOf} from '../../lib/regions';

/** What new invoices are counted in. The money of the chosen country comes first. */
export function HomeCurrency() {
  const [{homeCurrency, country}, setPref] = usePreferences();
  const options = useMemo(() => currencyNames().map((choice): PickerOption =>
    currencyDigits(choice.code) === null ? {...choice, disabled: true, note: t('Not available for invoices')} : choice), []);
  return <section className="card panel-card market-preferences">
    <SearchPicker quiet letters label={t('Home currency')} value={homeCurrency} options={options} first={regionOf(country)?.currencies ?? []}
      placeholder={t('Search currency or code')} onChange={code => setPref('homeCurrency', code)}
      hint={t('New invoices start in this currency. Saved ones keep theirs.')}/>
  </section>;
}
