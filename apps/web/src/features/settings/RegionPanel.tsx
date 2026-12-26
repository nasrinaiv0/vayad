import {formatDate, formatMinor} from '../../lib/format';
import {t} from '../../lib/i18n';
import {OFFERED} from '../../lib/i18n/load';
import {usePreferences, type DateFormat} from '../../lib/preferences';
import {CountryField} from './CountryField';
import {AppLanguage, FormatLanguage} from './LanguageFields';
import {HomeCurrency} from './MarketPreferences';
import {Block, Choice, ScopeNote} from './SettingsParts';
import './region.css';

const DATE_OPTIONS: ReadonlyArray<{value: DateFormat; label: string}> = [
  {value: 'auto', label: t('Auto')}, {value: 'dmy', label: 'D M Y'}, {value: 'mdy', label: 'M D Y'}, {value: 'ymd', label: 'Y-M-D'},
];

/** Country, language, currency and the date style, below a sample that uses all of them. */
export function RegionPanel() {
  const [prefs] = usePreferences();
  return <div className="panel-stack">
    <ScopeNote scope="device"/>
    <section className="card panel-card" aria-label={t('Format preview')}>
      <h2 className="choice-title">{t('How it looks')}</h2>
      <dl className="facts">
        <div><dt>{t('Amount')}</dt><dd>{formatMinor(prefs.homeCurrency, 123456789, {cents: true})}</dd></div>
        <div><dt>{t('Date')}</dt><dd>{formatDate('2026-12-31')}</dd></div>
      </dl>
    </section>
    <Block anchor="region" title={t('Country or region')}><CountryField/></Block>
    <Block anchor="language" title={t('Language')}>{OFFERED.length > 1 && <AppLanguage/>}<FormatLanguage/></Block>
    <Block anchor="currency" title={t('Home currency')}><HomeCurrency/></Block>
    <Block anchor="dates" title={t('Dates')}><DateChoice/></Block>
  </div>;
}

function DateChoice() {
  const [prefs, setPref] = usePreferences();
  return <Choice<DateFormat> label={t('Date format')} value={prefs.dateFormat} onChange={v => setPref('dateFormat', v)} options={DATE_OPTIONS}
    note={t('Auto follows your country and the language of dates.')}/>;
}
