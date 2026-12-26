import {useEffect, useMemo, useRef, useState} from 'react';
import {SearchPicker} from '../../components/ui/SearchPicker';
import {t} from '../../lib/i18n';
import {countryName, countryNames} from '../../lib/localNames';
import {usePreferences} from '../../lib/preferences';
import {findDeviceCountry} from '../../lib/regions';
import {CountrySuggestion} from './CountrySuggestion';

/** Where the device is, once the browser has said so. */
function useDeviceCountry(): string | null {
  const [found, setFound] = useState<string | null>(null);
  useEffect(() => {
    let open = true;
    void findDeviceCountry().then(country => { if (open) setFound(country); });
    return () => { open = false; };
  }, []);
  return found;
}

/** The country, and right after a choice what usually goes with it. */
export function CountryField() {
  const [{country, recentCountries}, setPref] = usePreferences();
  const device = useDeviceCountry();
  const options = useMemo(countryNames, []);
  const [chosen, setChosen] = useState<string | null>(null);
  const card = useRef<HTMLElement>(null);

  function choose(code: string) {
    setPref('recentCountries', [...new Set([country, ...recentCountries])].filter(recent => recent !== code).slice(0, 4));
    setPref('country', code);
    setChosen(code);
  }
  function used() {
    setChosen(null);
    // The button that was pressed is gone, so the keyboard goes back to the country.
    card.current?.querySelector('button')?.focus();
  }
  return <section className="card panel-card market-preferences" ref={card}>
    <SearchPicker quiet letters label={t('Country or region')} value={country} options={options} first={device ? [device, ...recentCountries] : recentCountries}
      placeholder={t('Search country or code')} onChange={choose}
      hint={t('{country}: Vayad makes your invoices, but does not register them with a tax authority. Check what the rules there ask for.', {country: countryName(country)})}/>
    {chosen && <CountrySuggestion key={chosen} country={chosen} onUsed={used}/>}
  </section>;
}
