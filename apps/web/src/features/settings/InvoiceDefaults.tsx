import {useWorkspaceData} from '../../lib/workspace';
import {Toggle} from '../../components/ui/primitives';
import {usePreferences, type InvoiceRange, type Preferences} from '../../lib/preferences';
import type {Route} from '../../lib/router';
import {DraftBranding} from './DraftBranding';
import {Connected} from './ProviderPanels';
import {Block, Choice, Info} from './SettingsParts';

function parseTerms(value: string): Preferences['paymentTermsDays'] {
  return value === '7' ? 7 : value === '14' ? 14 : value === '60' ? 60 : 30;
}

/** Everything a new invoice starts from, in one place. Server-side rules stay on the server. */
export function InvoiceDefaults({demoActive, onOpen, onSignIn}: {demoActive:boolean; onOpen: (route: Route) => void; onSignIn: () => void}) {
  const {local}=useWorkspaceData();
  const [prefs, setPref] = usePreferences();
  return <div className="panel-stack">
    <Block anchor="template" title="Default template">
      <div className="card panel-card"><p>Choose a layout for your next invoice.</p>
        <div><button type="button" className="button secondary" onClick={() => onOpen({view: 'templates'})}>Browse templates</button></div></div>
    </Block>
    <Block anchor="terms" title="Payment terms">
      <Choice<string> label="Default payment terms" value={String(prefs.paymentTermsDays)} onChange={v => setPref('paymentTermsDays', parseTerms(v))}
        options={[{value: '7', label: '7 days'}, {value: '14', label: '14 days'}, {value: '30', label: '30 days'}, {value: '60', label: '60 days'}]} note="Applied to new drafts."/>
    </Block>
    {!local && <Block anchor="numbering" title="Invoice numbering">
      <Info rows={[['Format', 'INV-0001, assigned in order'], ['When', 'At issuance, atomically on the server'], ['Status', 'Issuance is not enabled yet']]} note="Numbers are never reused or edited after issuance; corrections use credit notes."/>
    </Block>}
    <Block anchor="tax" title="Tax & discounts">
      <Info rows={[['Discounts', 'Fixed amount or percentage per line'], ['Tax', 'Inclusive or exclusive per line'], ['Rounding', 'Half-up at each line, per currency']]} note="Philippine VAT and BIR requirements need qualified review before issuing real invoices."/>
    </Block>
    <Block anchor="branding" title="Branding & logo"><DraftBranding/></Block>
    {!local && <Block anchor="methods" title="Payment methods"><Connected paymentsOnly user={null} onSignIn={onSignIn} onOpen={onOpen}/></Block>}
    {demoActive && <Block anchor="range" title="Invoice list" scope="device">
      <div className="card panel-card"><ul className="toggle-list"><li><span>Show outstanding balances</span>
        <Toggle label="Show outstanding balances" checked={prefs.showOutstanding} onChange={v => setPref('showOutstanding', v)}/></li></ul></div>
      <Choice<InvoiceRange> label="Invoice date range" value={prefs.invoiceRange} onChange={v => setPref('invoiceRange', v)}
        options={[{value: 'all', label: 'All time'}, {value: '30', label: 'Last 30 days'}, {value: '90', label: 'Last 90 days'}]} note="Applied when you open Invoices."/>
    </Block>}
  </div>;
}
