import {Download, Plus, Smartphone} from 'lucide-react';
import {Icon, PageHeader} from '../../components/ui/primitives';
import {LoadingRegion, RowsSkeleton} from '../../components/ui/Skeletons';
import {addDays, useDraft, useDraftTotals} from '../../lib/draft';
import {localToday} from '../../lib/format';
import {android} from '../../utils/android';
import type {Route} from '../../lib/router';
import {StartCard} from '../home/StartCard';
import {InvoiceListRow} from './InvoiceListRow';
import {numberAfter} from './numberRule';
import './list.css';

/** The Free plan's one invoice. It lives on this device and looks like any other invoice in a list. */
function DeviceInvoice({onOpen}: {onOpen: () => void}) {
  const {draft, lastNumber} = useDraft();
  const {state} = useDraftTotals(draft);
  const today = localToday(), due = addDays(draft.issueDate, draft.termsDays);
  if (state.status === 'loading') return <LoadingRegion label="Loading your invoice"><RowsSkeleton rows={1} shape="tile"/></LoadingRegion>;
  const total = state.status === 'ready' ? state.totals.total : null;
  // Without an answer the amount stays open. It never reads as an invoice about nothing.
  const free = total !== null && Number(total) === 0;
  return <ul className="rows"><li className="row-item"><InvoiceListRow today={today} onOpen={onOpen} invoice={{number: draft.snapshot?.draft_number?.trim() || numberAfter(lastNumber), client_name: draft.clientName,
    issue_date: draft.issueDate, due_date: due, currency: draft.currency, total, balance: total, state: free ? 'nothing_to_pay' : today > due ? 'overdue' : 'due'}}/></li></ul>;
}

/** Invoices on the Free plan. */
export function DeviceInvoices({onNew, onOpen}: {onNew: () => void; onOpen: (route: Route) => void}) {
  const {dirty} = useDraft();
  const newInvoice = <button type="button" className="button primary" onClick={onNew}><Icon as={Plus} size={18}/>New invoice</button>;
  return <section className="invoices device-invoices" aria-label="Invoices">
    <PageHeader title="Invoices" action={dirty ? newInvoice : undefined} meta={<span className="plan-eyebrow"><Icon as={Smartphone} size={16}/>Free</span>}/>
    {dirty ? <section className="card list-card invoice-list" aria-label="Your invoice"><DeviceInvoice onOpen={() => onOpen({view: 'invoice-editor'})}/></section>
      : <StartCard title="Your first invoice" action={newInvoice}>Add a client and your items, check the total and download a PDF.</StartCard>}
    <section className="card keep-card" aria-labelledby="keep-title">
      <h2 id="keep-title">Keep every invoice</h2>
      <p>With Premium your invoices are saved to your account, and you see what is due, late and paid.</p>
      <div className="button-row"><button type="button" className="button secondary" onClick={() => onOpen({view: 'premium'})}>Compare plans</button>
        <button type="button" className="button ghost" onClick={() => onOpen({view: 'templates'})}>See designs</button></div>
    </section>
    <p className="device-note"><Icon as={Download} size={17}/>Your invoice and contacts stay {android ? 'on this device' : 'in this browser'} until you log out. Download a PDF to keep a copy.</p>
  </section>;
}
