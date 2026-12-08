import type {ReactNode} from 'react';
import {FileText} from 'lucide-react';
import {Icon, StatusChip} from '../../components/ui/primitives';
import {formatDate, formatMinor} from '../../lib/format';
import type {DemoInvoice} from '../../lib/workspace';

export function InvoiceRow({invoice, onOpen, selected = false, showDate = true, showOutstanding = false, trailing, extra = false}: {
  invoice: DemoInvoice; onOpen: () => void; selected?: boolean; showDate?: boolean; showOutstanding?: boolean; trailing?: ReactNode; extra?: boolean;
}) {
  return <li className={'row-item' + (selected ? ' selected' : '') + (extra ? ' wide-only-row' : '')}>
    <button type="button" className="row" onClick={onOpen} aria-current={selected ? 'true' : undefined}>
      <span className="row-icon"><Icon as={FileText} size={18}/></span>
      <span className="row-main">
        <strong>{invoice.client_name}</strong>
        <small>{invoice.number}{showDate && <> · {formatDate(invoice.issue_date, 'short')}</>}</small>
      </span>
      <span className="row-end">
        <strong className="amount">{formatMinor(invoice.currency, invoice.total_minor, {cents: true})}</strong>
        {showOutstanding && invoice.lifecycle === 'issued' && invoice.outstanding_minor > 0 && <small className="tone-muted">
          {formatMinor(invoice.currency, invoice.outstanding_minor, {cents: true})} due
        </small>}
        <StatusChip status={invoice.status}/>
      </span>
    </button>
    {trailing}
  </li>;
}
