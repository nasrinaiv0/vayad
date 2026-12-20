import {formatDate, formatMinor} from '../../lib/format';
import {usePreferences, type DateFormat} from '../../lib/preferences';
import {Block, Choice} from './SettingsParts';
import {MarketPreferences} from './MarketPreferences';
import {useWorkspaceData} from '../../lib/workspace';
import {Markets} from './Policies';

const DATE_OPTIONS: ReadonlyArray<{value: DateFormat; label: string}> = [
  {value: 'auto', label: 'Auto'}, {value: 'dmy', label: 'D M Y'}, {value: 'mdy', label: 'M D Y'}, {value: 'ymd', label: 'Y-M-D'},
];

/** Language, region, currency and the date style, with a sample that uses all of them. */
export function RegionPanel() {
  const [prefs] = usePreferences();
  const {local} = useWorkspaceData();
  return <div className="panel-stack">
    <section className="card panel-card appearance-preview" aria-label="Format preview">
      <div className="choice-head"><h2 className="choice-title">Format preview</h2></div>
      <dl className="facts">
        <div><dt>Amount</dt><dd>{formatMinor(prefs.homeCurrency, 123456789, {cents: true})}</dd></div>
        <div><dt>Date</dt><dd>{formatDate('2026-12-31')}</dd></div>
      </dl>
    </section>
    <Block anchor="language" title="Language" scope="device"><MarketPreferences field="language"/></Block>
    <Block anchor="region" title="Country or region" scope="device"><MarketPreferences field="country"/>{local
      ? <p className="fine-print">Local mode only prepares estimates. It cannot issue tax invoices or collect payments.</p>
      : <Markets/>}</Block>
    <Block anchor="currency" title="Home currency" scope="device"><MarketPreferences field="homeCurrency"/></Block>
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
