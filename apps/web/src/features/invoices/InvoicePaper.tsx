import {formatDate, formatDecimal, groupDecimal} from '../../lib/format';

export interface PaperLine {
  description: string;
  detail: string;
  amount: string;
}

export interface PaperProps {
  number: string;
  status: string;
  seller: string;
  logo?: string | null;
  client: string;
  currency: string;
  issueDate: string | null;
  dueDate: string | null;
  lines: readonly PaperLine[];
  subtotal: string | null;
  discount: string | null;
  tax: string | null;
  total: string | null;
  draft: boolean;
}

/** Invoice document preview. Paper stays light in both themes, like a printed page. */
export function InvoicePaper(props: PaperProps) {
  const money = (value: string | null) => value === null ? '—' : formatDecimal(props.currency, value);
  return <article className="paper print-area" aria-label={(props.draft ? 'Draft estimate preview ' : 'Invoice preview ') + props.number}>
    <div className="paper-top">
      <div><span className="paper-rule" aria-hidden="true"/><h3>{props.draft ? 'ESTIMATE' : 'INVOICE'}</h3></div>
      <span className="paper-number">{props.number}</span>
    </div>
    <div className="paper-parties">
      <div>{props.draft && props.logo && <img className="draft-brand-logo" src={props.logo} alt=""/>}
        <small>FROM</small><strong>{props.seller}</strong></div>
      <div><small>BILL TO</small><strong>{props.client || 'Client not set'}</strong></div>
    </div>
    {(props.issueDate || props.dueDate) && <div className="paper-dates">
      {props.issueDate && <span>Issued {formatDate(props.issueDate)}</span>}
      {props.dueDate && <span>Due {formatDate(props.dueDate)}</span>}
    </div>}
    <table>
      <thead><tr><th scope="col">Description</th><th scope="col">Amount</th></tr></thead>
      <tbody>{props.lines.map((line, index) => <tr key={index}>
        <td><span>{line.description}</span><small>{line.detail}</small></td>
        <td>{line.amount === '' ? '—' : formatDecimal(props.currency, line.amount)}</td>
      </tr>)}</tbody>
    </table>
    <dl className="paper-totals">
      <div><dt>Subtotal</dt><dd>{money(props.subtotal)}</dd></div>
      {props.discount !== null && props.discount !== '0.00' && props.discount !== '0' && <div><dt>Discount</dt><dd>−{money(props.discount)}</dd></div>}
      {props.tax !== null && props.tax !== '0.00' && props.tax !== '0' && <div><dt>Tax</dt><dd>{money(props.tax)}</dd></div>}
      <div className="paper-grand"><dt>TOTAL</dt><dd>{props.total === null ? '—' : props.currency + ' ' + groupDecimal(props.total)}</dd></div>
    </dl>
    <p className="paper-foot">{props.draft ? 'Draft estimate · not a tax invoice · no payment obligation' : props.status}</p>
  </article>;
}
