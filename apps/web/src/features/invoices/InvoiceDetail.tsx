import {useState} from 'react';
import {ArrowLeft, Ban, CalendarClock, CircleCheck, CircleDot, Hourglass, Printer, Share2} from 'lucide-react';
import {EmptyState, ErrorState, FictionalLabel, Icon, PageHeader, StatusChip, type IconType} from '../../components/ui/primitives';
import {formatDate, formatDecimal, formatInstant, formatMinor, minorToDecimal} from '../../lib/format';
import type {Route} from '../../lib/router';
import {STATUS_LABEL, useWorkspaceData, type DemoInvoice} from '../../lib/workspace';
import {useDocumentPrint, ShareDialog} from '../share/ShareDialog';
import {useShareAccess} from '../share/shareAccess';
import {InvoicePaper, type PaperProps} from './InvoicePaper';
import {DetailSkeleton} from '../../components/ui/Skeletons';

export function paperFor(invoice: DemoInvoice, seller: string): PaperProps {
  return {
    number: invoice.number, status: STATUS_LABEL[invoice.status] + ' · Fictional sample', seller, client: invoice.client_name,
    currency: invoice.currency, issueDate: invoice.issue_date, dueDate: invoice.due_date,
    lines: invoice.lines.map(l => ({description: l.description, detail: `${l.quantity}${l.unit ? ' ' + l.unit : ''} × ${formatDecimal(invoice.currency, l.unit_price)}`, amount: l.amount})),
    subtotal: invoice.subtotal, discount: null, tax: invoice.tax_total,
    total: minorToDecimal(invoice.currency, invoice.total_minor), draft: invoice.lifecycle === 'draft',
  };
}

export function invoiceShareText(invoice: DemoInvoice, seller: string): string {
  return [`Invoice ${invoice.number} from ${seller}`, `Bill to: ${invoice.client_name}`,
    `Amount due: ${formatMinor(invoice.currency, invoice.outstanding_minor, {cents: true})} of ${formatMinor(invoice.currency, invoice.total_minor, {cents: true})}`,
    `Due: ${formatDate(invoice.due_date)}`, 'Fictional sample data.'].join('\n');
}

const STEP: Record<string, {label: string; icon: IconType; tone: string}> = {
  provider_accepted: {label: 'Accepted by email provider', icon: CircleCheck, tone: 'positive'},
  delivered: {label: 'Delivered', icon: CircleCheck, tone: 'positive'},
  scheduled: {label: 'Scheduled', icon: CalendarClock, tone: 'accent'},
  retry_scheduled: {label: 'Retrying', icon: Hourglass, tone: 'warning'},
  cancelled: {label: 'Cancelled', icon: Ban, tone: 'muted'},
  skipped: {label: 'Skipped', icon: Ban, tone: 'muted'},
  completed: {label: 'Checked, nothing sent', icon: CircleDot, tone: 'muted'},
  unknown: {label: 'Outcome unknown · review', icon: Hourglass, tone: 'warning'},
  bounced: {label: 'Bounced', icon: Ban, tone: 'danger'},
  failed: {label: 'Failed', icon: Ban, tone: 'danger'},
  dead_letter: {label: 'Failed · review', icon: Ban, tone: 'danger'},
};

export function InvoiceDetail({id, demoActive, onOpen}: {id: string; demoActive: boolean; onOpen: (route: Route) => void}) {
  const {state, retry} = useWorkspaceData();
  const printDocument = useDocumentPrint(state);
  const {printWith, checking, message} = useShareAccess({open: true, version: state, onStale: () => undefined});
  const [share, setShare] = useState(false);
  if (state.status === 'loading') return <DetailSkeleton label="Loading invoice"/>;
  if (state.status === 'error') return <ErrorState message={state.message} onRetry={retry}/>;
  const invoice = demoActive && state.status === 'ready' ? state.data.invoices.find(i => i.id === id) : undefined;
  if (state.status !== 'ready' || !invoice) {
    return <EmptyState level={1} title="Invoice not found" action={<button type="button" className="button secondary" onClick={() => onOpen({view: 'invoices'})}>Back to invoices</button>}>
      It may belong to another workspace or no longer exist.
    </EmptyState>;
  }
  const data = state.data;
  const delivery = invoice.delivery === 'provider_accepted' ? 'Accepted by email provider' : invoice.delivery === 'none' ? 'Not sent' : invoice.delivery === 'bounced' ? 'Bounced' : 'Unknown';
  return <section className="detail" aria-labelledby="detail-title">
    <button type="button" className="link-button invoice-back"
      onClick={() => window.history.state?.fromInvoices ? window.history.back() : onOpen({view: 'invoices'})}>
      <Icon as={ArrowLeft} size={18}/>Back to invoices
    </button>
    <PageHeader title={invoice.number} subtitle={<>{invoice.client_name} · {invoice.lifecycle === 'draft' ? 'Draft' : 'Finalized'}</>} meta={<FictionalLabel/>}/>
    <h2 id="detail-title" className="visually-hidden">Invoice {invoice.number}</h2>
    <div className="detail-grid">
      <div className="detail-paper">
        {invoice.lifecycle === 'issued' && <div className="balance-summary">
          <div><StatusChip status={invoice.status}/><span>{invoice.outstanding_minor ? 'Due ' + formatDate(invoice.due_date) : 'Paid in full'}</span></div>
          <strong className="amount">{formatMinor(invoice.currency, invoice.outstanding_minor, {cents: true})} due</strong>
        </div>}
        <InvoicePaper {...paperFor(invoice, data.workspace_name)}/>
        <div className="button-stack">
          <button type="button" className="button primary block" onClick={() => setShare(true)}><Icon as={Share2} size={18}/>Share invoice</button>
          <button type="button" className="button secondary block" aria-disabled={checking} onClick={() => void printWith(() => printDocument(invoice.number))}><Icon as={Printer} size={18}/>Save as PDF or print</button>
          <p role="status" className="field-hint">{message}</p>
        </div>
      </div>
      <div className="detail-side">
        <section className="card" aria-labelledby="pay-title">
          <div className="section-header"><h2 id="pay-title">Payment</h2><StatusChip status={invoice.status}/></div>
          <dl className="facts">
            <div><dt>Total</dt><dd className="amount">{formatMinor(invoice.currency, invoice.total_minor, {cents: true})}</dd></div>
            <div><dt>Paid (verified)</dt><dd className="amount tone-positive">{formatMinor(invoice.currency, invoice.paid_minor, {cents: true})}</dd></div>
            <div><dt>Outstanding</dt><dd className="amount tone-warning">{formatMinor(invoice.currency, invoice.outstanding_minor, {cents: true})}</dd></div>
            <div><dt>Issued</dt><dd>{formatDate(invoice.issue_date)}</dd></div>
            <div><dt>Due</dt><dd>{formatDate(invoice.due_date)}</dd></div>
            <div><dt>Delivery</dt><dd>{delivery}</dd></div>
          </dl>
          <p className="fine-print">Payments count only when verified by the payment provider or recorded by the owner. Provider acceptance is not proof the client read the email.</p>
        </section>
        <section className="card" aria-labelledby="auto-title">
          <div className="section-header"><h2 id="auto-title">Automation</h2><span className="badge">{invoice.automation === 'none' ? 'Off' : invoice.automation}</span></div>
          {invoice.schedule.length === 0 ? <p className="muted-note">No workflow is assigned to this invoice.</p> :
            <ol className="timeline">{invoice.schedule.map((step, i) => {
              const meta = STEP[step.state] ?? {label: step.state, icon: CircleDot, tone: 'muted'};
              return <li key={i} className={'tone-' + meta.tone}>
                <span className="timeline-dot"><Icon as={meta.icon} size={16}/></span>
                <span className="timeline-body"><strong>{step.step}</strong><small>{formatInstant(step.local, data.timezone)} · {meta.label}</small>
                  {step.reason && step.state !== 'provider_accepted' && step.state !== 'scheduled' && <small className="reason">{step.reason}</small>}</span>
              </li>;
            })}</ol>}
          <button type="button" className="link-button" onClick={() => onOpen({view: 'automation'})}>Explore reminder schedules</button>
          <p className="fine-print">Pause, resume and cancel need a connected server workspace. Reminders stop automatically once payment is verified.</p>
        </section>
      </div>
    </div>
    <ShareDialog documentVersion={invoice} open={share} onClose={() => setShare(false)} fileName={invoice.number} subtitle={invoice.client_name + ' · ' + (invoice.lifecycle === 'draft' ? 'Draft' : 'Finalized invoice')}
      subject={'Invoice ' + invoice.number} text={invoiceShareText(invoice, data.workspace_name)}/>
  </section>;
}
