import {Badge} from '../../components/ui/primitives';
import {amountWords, dueWords, STATE_WORDS, type Amounts} from './invoiceWords';
import {longAmount} from '../../lib/format';
import type {ListedInvoice} from './personalInvoices';
import './invoiceRow.css';

/** One invoice: whose it is, its number, when it is due, what is open and one state. */
export function InvoiceListRow({invoice, today, disabled = false, onOpen}: {
  invoice: Pick<ListedInvoice, 'number' | 'client_name' | 'issue_date' | 'due_date'> & Amounts; today: string; disabled?: boolean; onOpen: () => void;
}) {
  const {label, tone} = STATE_WORDS[invoice.state];
  const amount = invoice.total === null ? null : amountWords(invoice);
  return <button type="button" className="row invoice-row" data-long={longAmount(amount)} disabled={disabled} onClick={onOpen}>
    <span className="row-main"><strong dir="auto">{invoice.client_name || 'No client'}</strong>{' '}
      <small><span><span className="invoice-number" dir="auto">{invoice.number || 'No number'}</span></span> <span>{dueWords(invoice, today)}</span></small></span>{' '}
    <span className="row-end">{amount && <strong className="amount">{amount}</strong>} <Badge tone={tone}>{label}</Badge></span>
  </button>;
}
