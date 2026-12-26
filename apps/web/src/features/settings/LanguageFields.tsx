import {useMemo, useState} from 'react';
import {SearchPicker} from '../../components/ui/SearchPicker';
import {language, t} from '../../lib/i18n';
import {changeLanguage, chosenLanguage, deviceLanguage, OFFERED} from '../../lib/i18n/load';
import {T} from '../../lib/i18n/T';
import {usePreferences} from '../../lib/preferences';
import {navigate} from '../../lib/router';
import {appLanguages, formatLanguages, ownName} from './languageOptions';

const DEVICE = 'device';
type Change = 'idle' | 'opening' | 'failed';

/** What language Vayad speaks. The page opens again in the new one, because every word on it changes. */
export function AppLanguage() {
  const [change, setChange] = useState<Change>('idle');
  const chosen = chosenLanguage() ?? DEVICE;
  const options = useMemo(() => {
    const speaks = OFFERED.find(({code}) => code === deviceLanguage());
    return [{code: DEVICE, name: t('Same as this device'), ...(speaks ? {note: speaks.name} : {})}, ...appLanguages(OFFERED)];
  }, []);
  async function choose(code: string) {
    if (code === chosen) return;
    setChange('opening');
    if (!await changeLanguage(code === DEVICE ? null : code)) setChange('failed');
  }
  return <section className="card panel-card market-preferences">
    <SearchPicker label={t('App language')} value={chosen} options={options} codes={false} first={[DEVICE, deviceLanguage()]} letters={options.length > 60}
      placeholder={t('Search languages')} disabled={change === 'opening'} onChange={code => void choose(code)}/>
    {change === 'opening' && <p className="field-hint" role="status">{t('Opening Vayad in the new language')}</p>}
    {change === 'failed' && <p className="field-error" role="alert">{t('The language didn’t load. Check your connection and try again.')}</p>}
    {language().code !== 'en' && <p className="field-hint"><T text="This translation was made by a computer. <report>Report a wrong word</report>"
      tags={{report: <button type="button" className="link-button" onClick={() => navigate({view: 'settings', section: 'report'})}/>}}/></p>}
  </section>;
}

/** Whose dates and digits are used, for people who read the app in one language and count in another. */
export function FormatLanguage() {
  const [{formatLanguage}, setPref] = usePreferences();
  const shown = formatLanguage === 'app' ? {name: t('Same as the app')} : {name: ownName(formatLanguage) ?? formatLanguage, lang: formatLanguage};
  return <section className="card panel-card market-preferences">
    <SearchPicker label={t('Dates and numbers')} value={formatLanguage} options={formatLanguages} shown={shown} codes={false} letters={false}
      first={['app']} placeholder={t('Search languages')} onChange={code => setPref('formatLanguage', code)}
      hint={OFFERED.length > 1 ? t('Changes month names, digits and separators only.') : t('Changes month names, digits and separators only. Vayad’s own words are in English.')}/>
  </section>;
}
