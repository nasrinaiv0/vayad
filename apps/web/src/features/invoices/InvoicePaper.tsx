import type {Party, SnapshotFields} from '../../lib/snapshotFields';
import type {CatalogTemplate} from '../../lib/catalogTemplate';
import {formatDate, formatDecimal, groupDecimal} from '../../lib/format';
import '../../template-tokens.css';
import './catalogPaper.css';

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
  beforeTax?: string | null;
  tax: string | null;
  total: string | null;
  draft: boolean;
  notes?: string;
  terms?: string;
  fields?: SnapshotFields;
  catalogTemplate?: CatalogTemplate;
}

export function PaperContact({party}: {party: Party | null | undefined}) {
  if (!party) return null;
  return <>{[party.address, party.email, party.phone, party.website, party.tax_id ? 'Tax ID ' + party.tax_id : '']
    .map((text, index) => text && <small className="paper-contact" key={index}>{text}</small>)}</>;
}

export function PaperFields({fields, notes, terms}: {fields: SnapshotFields | undefined; notes?: string; terms?: string}) {
  const extras = Object.entries(fields?.custom_fields ?? {});
  return <>
    {fields?.reference && <p>Reference {fields.reference}</p>}
    {extras.map(([label, text]) => <p key={label}><strong>{label}</strong> {text}</p>)}
    {notes && <p>{notes}</p>}
    {terms && <p>{terms}</p>}
    {fields?.policies && <div><h3>Terms &amp; policies</h3><p>{fields.policies}</p></div>}
    {fields?.payment_instructions && <div><h3>Payment instructions</h3><p>{fields.payment_instructions}</p></div>}
  </>;
}

/** Invoice document preview. Paper stays light in both themes, like a printed page. */
export function InvoicePaper(props: PaperProps) {
  const money = (value: string | null) => value === null ? '—' : formatDecimal(props.currency, value);
  const template = props.catalogTemplate;
  return <article className={'paper print-area' + (template ? ' catalog-paper ' + template.id : '')}
    data-template={template?.id} data-layout={template?.layout} data-orientation={template?.orientation}
    aria-label={(props.draft ? 'Draft estimate preview ' : 'Invoice preview ') + props.number}>
    <div className="paper-top">
      <div><span className="paper-rule" aria-hidden="true"/><h3>{props.draft ? 'ESTIMATE' : 'INVOICE'}</h3></div>
      <span className="paper-number">{props.number}</span>
    </div>
    <div className="paper-parties">
      <div>{props.draft && props.logo && <img className="draft-brand-logo" src={props.logo} alt=""/>}
        <small>FROM</small><strong className={props.logo ? undefined : 'paper-wordmark'}>{props.seller || 'Your business'}</strong><PaperContact party={props.fields?.sender}/></div>
      <div><small>BILL TO</small><strong>{props.client || 'Client not set'}</strong><PaperContact party={props.fields?.customer}/></div>
    </div>
    {(props.issueDate || props.dueDate) && <div className="paper-dates">
      {props.issueDate && <span>{props.draft ? 'Estimate date' : 'Issued'} {formatDate(props.issueDate)}</span>}
      {props.dueDate && <span>{props.draft ? 'Proposed due date' : 'Due'} {formatDate(props.dueDate)}</span>}
    </div>}
    <table>
      <thead><tr><th scope="col">Description</th><th scope="col">Amount</th></tr></thead>
      <tbody>{props.lines.map((line, index) => <tr key={index}>
        <td><span>{line.description}</span><small>{line.detail}</small></td>
        <td>{line.amount === '' ? '—' : formatDecimal(props.currency, line.amount)}</td>
      </tr>)}</tbody>
    </table>
    <dl className="paper-totals">
      <div><dt>{props.beforeTax != null ? 'Quoted subtotal' : 'Subtotal'}</dt><dd>{money(props.subtotal)}</dd></div>
      {props.discount !== null && !/^0(?:\.0+)?$/.test(props.discount) && <div><dt>Discount</dt><dd>−{money(props.discount)}</dd></div>}
      {props.beforeTax != null && <div><dt>Subtotal before tax</dt><dd>{money(props.beforeTax)}</dd></div>}
      {props.tax !== null && !/^0(?:\.0+)?$/.test(props.tax) && <div><dt>{props.beforeTax != null ? 'Tax (included where marked)' : 'Tax'}</dt><dd>{money(props.tax)}</dd></div>}
      <div className="paper-grand"><dt>TOTAL</dt><dd>{props.total === null ? '—' : props.currency + ' ' + groupDecimal(props.total)}</dd></div>
    </dl>
    {(props.fields?.reference || props.fields?.payment_instructions || props.fields?.policies || Object.keys(props.fields?.custom_fields ?? {}).length > 0 || props.notes || props.terms) &&
      <section className="paper-extra"><PaperFields fields={props.fields} {...(props.notes ? {notes: props.notes} : {})} {...(props.terms ? {terms: props.terms} : {})}/></section>}
    <p className="paper-foot">{props.draft ? 'Draft estimate · not a tax invoice · no payment obligation' : props.status}</p>
  </article>;
}
