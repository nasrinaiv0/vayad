import {formatDate, formatMinor} from '../../lib/format';
import {usePreferences, type DateFormat} from '../../lib/preferences';
import {Block, Choice, ScopeNote} from './SettingsParts';
import {MarketPreferences} from './MarketPreferences';
import {Markets} from './Policies';

const DATE_OPTIONS: ReadonlyArray<{value: DateFormat; label: string}> = [
  {value: 'auto', label: 'Auto'}, {value: 'dmy', label: 'D M Y'}, {value: 'mdy', label: 'M D Y'}, {value: 'ymd', label: 'Y-M-D'},
];

/** Language, region, currency and the date style, with a sample that uses all of them. */
export function RegionPanel() {
  const [prefs] = usePreferences();
  return <div className="panel-stack">
    <ScopeNote scope="device"/>
    <section className="card panel-card" aria-label="Format preview">
      <h2 className="choice-title">How it looks</h2>
      <dl className="facts">
        <div><dt>Amount</dt><dd>{formatMinor(prefs.homeCurrency, 123456789, {cents: true})}</dd></div>
        <div><dt>Date</dt><dd>{formatDate('2026-12-31')}</dd></div>
      </dl>
    </section>
    <Block anchor="language" title="Language"><MarketPreferences field="language"/></Block>
    <Block anchor="region" title="Country or region"><MarketPreferences field="country"/>{prefs.country === 'PH' && <Markets/>}</Block>
    <Block anchor="currency" title="Home currency"><MarketPreferences field="homeCurrency"/></Block>
    <Block anchor="dates" title="Dates">
      <DateChoice/>
    </Block>
  </div>;
}

function DateChoice() {
  const [prefs, setPref] = usePreferences();
  return <Choice<DateFormat> label="Date format" value={prefs.dateFormat} onChange={v => setPref('dateFormat', v)} options={DATE_OPTIONS}
    note="Auto follows your formatting language."/>;
}
