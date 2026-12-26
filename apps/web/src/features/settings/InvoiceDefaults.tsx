import {Globe} from 'lucide-react';
import {Toggle} from '../../components/ui/primitives';
import {useSubscription} from '../../lib/entitlement';
import {useDraft} from '../../lib/draft';
import {usePreferences, type InvoiceRange, type Preferences} from '../../lib/preferences';
import {useProfile} from '../../lib/profile';
import type {Route} from '../../lib/router';
import {TitleChoice} from '../invoices/TitleChoice';
import {DraftBranding, DraftSender} from './DraftBranding';
import {PaperSwatch} from './PaperSwatch';
import {Block, Choice, Info, LinkRow, ScopeNote} from './SettingsParts';

function parseTerms(value: string): Preferences['paymentTermsDays'] {
  return value === '7' ? 7 : value === '14' ? 14 : value === '60' ? 60 : 30;
}

/** Everything a new invoice starts from, in one place. Server-side rules stay on the server. */
export function InvoiceDefaults({demoActive, onOpen}: {demoActive: boolean; onOpen: (route: Route) => void}) {
  const [prefs, setPref] = usePreferences();
  const paid = useSubscription();
  const {state} = useProfile();
  const {invoiceTitle, saveInvoiceTitle} = useDraft();
  const design = paid && state.status === 'ready' ? state.profile?.design?.name : undefined;
  return <div className="panel-stack">
    <ScopeNote scope="device"/>
    <Block anchor="template" title="Template">
      <div className="card panel-card template-setting">
        <PaperSwatch/>
        <strong>{design || 'Standard'}</strong>
        <button type="button" className="button secondary" onClick={() => onOpen({view: 'templates'})}>Browse templates</button>
      </div>
    </Block>
    <Block anchor="title" title="Title">
      <div className="card panel-card"><TitleChoice value={invoiceTitle} onChange={saveInvoiceTitle}/></div>
    </Block>
    <Block anchor="terms" title="Payment terms">
      <Choice<string> label="Payment is due after" value={String(prefs.paymentTermsDays)} onChange={v => setPref('paymentTermsDays', parseTerms(v))}
        options={[{value: '7', label: '7 days'}, {value: '14', label: '14 days'}, {value: '30', label: '30 days'}, {value: '60', label: '60 days'}]} note="Sets the due date of new invoices."/>
      <ul className="card grouped"><LinkRow icon={Globe} title="Home currency" sub={`New invoices start in ${prefs.homeCurrency}`} onClick={() => onOpen({view: 'settings', section: 'currency'})}/></ul>
    </Block>
    {!paid && <Block anchor="sender" title="Sender"><DraftSender/></Block>}
    <Block anchor="branding" title="Sender and logo"><DraftSender/><DraftBranding/></Block>
    {demoActive && <Block anchor="range" title="Invoice list">
      <div className="card panel-card"><ul className="toggle-list"><li><span>Show outstanding balances</span>
        <Toggle label="Show outstanding balances" checked={prefs.showOutstanding} onChange={v => setPref('showOutstanding', v)}/></li></ul></div>
      <Choice<InvoiceRange> label="Invoice date range" value={prefs.invoiceRange} onChange={v => setPref('invoiceRange', v)}
        options={[{value: 'all', label: 'All time'}, {value: '30', label: 'Last 30 days'}, {value: '90', label: 'Last 90 days'}]} note="Applied when you open Invoices."/>
    </Block>}
    <Block anchor="tax" title="Numbers and tax">
      <Info rows={[['Invoice number', 'Vayad counts on from your last one, and you can change it'], ['Discount', 'Per item, as an amount or a percentage'],
        ['Tax', 'Per item, included or added'], ['Rounding', 'Half up on each line']]}
        note="Vayad doesn’t register invoices with a tax authority. Check what your country asks an invoice to show."/>
    </Block>
  </div>;
}
