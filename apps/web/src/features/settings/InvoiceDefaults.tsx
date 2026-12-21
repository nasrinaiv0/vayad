import {useWorkspaceData} from '../../lib/workspace';
import {Toggle} from '../../components/ui/primitives';
import {usePreferences, type InvoiceRange, type Preferences} from '../../lib/preferences';
import type {Route} from '../../lib/router';
import {useSubscription} from '../../lib/entitlement';
import {useProfile} from '../../lib/profile';
import {DraftBranding, DraftSender} from './DraftBranding';
import {Block, Choice, Info} from './SettingsParts';

function parseTerms(value: string): Preferences['paymentTermsDays'] {
  return value === '7' ? 7 : value === '14' ? 14 : value === '60' ? 60 : 30;
}

/** Everything a new invoice starts from, in one place. Server-side rules stay on the server. */
export function InvoiceDefaults({demoActive, onOpen}: {demoActive:boolean; onOpen: (route: Route) => void}) {
  const {local}=useWorkspaceData();
  const [prefs, setPref] = usePreferences();
  const paid = useSubscription();
  const {state} = useProfile();
  const design = paid && state.status === 'ready' ? state.profile?.design?.name : undefined;
  return <div className="panel-stack">
    <Block anchor="template" title="Default template">
      <div className="card panel-card template-setting">
        <span className="template-swatch" aria-hidden="true"><span/><span/><span/></span>
        <strong>{design || 'Standard'}</strong>
        <button type="button" className="button secondary" onClick={() => onOpen({view: 'templates'})}>Browse templates</button>
      </div>
    </Block>
    {!paid && <Block anchor="sender" title="Sender" scope="device"><DraftSender/></Block>}
    <Block anchor="terms" title="Payment terms">
      <Choice<string> label="Default payment terms" value={String(prefs.paymentTermsDays)} onChange={v => setPref('paymentTermsDays', parseTerms(v))}
        options={[{value: '7', label: '7 days'}, {value: '14', label: '14 days'}, {value: '30', label: '30 days'}, {value: '60', label: '60 days'}]} note="Applied to new drafts."/>
    </Block>
    {!local && <Block anchor="numbering" title="Invoice numbering">
      <p className="card panel-card">Drafts have no official number. Vayad can’t issue tax invoices.</p>
    </Block>}
    <Block anchor="tax" title="Tax & discounts">
      <Info rows={[['Discount per item', 'Amount or percentage'], ['Tax per item', 'Included or added'], ['Rounding', 'Half up per line, in the invoice currency']]}
        note="Check local tax rules before using an estimate. Vayad doesn’t file or verify taxes."/>
    </Block>
    <Block anchor="branding" title="Branding & logo"><DraftBranding/></Block>
    {demoActive && <Block anchor="range" title="Invoice list" scope="device">
      <div className="card panel-card"><ul className="toggle-list"><li><span>Show outstanding balances</span>
        <Toggle label="Show outstanding balances" checked={prefs.showOutstanding} onChange={v => setPref('showOutstanding', v)}/></li></ul></div>
      <Choice<InvoiceRange> label="Invoice date range" value={prefs.invoiceRange} onChange={v => setPref('invoiceRange', v)}
        options={[{value: 'all', label: 'All time'}, {value: '30', label: 'Last 30 days'}, {value: '90', label: 'Last 90 days'}]} note="Applied when you open Invoices."/>
    </Block>}
  </div>;
}
