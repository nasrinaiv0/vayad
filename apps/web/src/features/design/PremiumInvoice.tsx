import type {Party, SnapshotFields} from '../../lib/snapshotFields';
import {useId, type CSSProperties, type ReactNode} from 'react';
import '@fontsource-variable/cinzel';
import '@fontsource-variable/playfair-display';
import './premium.css';
import {Artwork} from './Artwork';
import {fieldPath} from './artwork';
import {backdropStrength, headingInk, ruleInk} from './brand';
import {useLogoMark} from './logoMark';
import {Payment} from './Payment';
import {methodsText, type PaymentMethod} from './scan';
import {onColour, type TemplateSpec} from './spec';

/** Everything Vayad prints. The design never supplies text; it only shapes the page. */
export interface PremiumLine { description: string; detail: string; quantity: string; unitPrice: string; amount: string }
export interface PremiumSeller {
  name: string; tagline: string; category: string; email: string; phone: string; address: string; website: string; taxId: string;
  logo: string | null; payment: string;
  /** Up to three ways to pay, each with its own QR code. */
  methods?: readonly PaymentMethod[];
}
export interface PremiumContent {
  seller: PremiumSeller; client: string; number: string; issueDate: string | null; dueDate: string | null; terms: string;
  currency: string; lines: readonly PremiumLine[]; subtotal: string | null; discount: string | null; tax: string | null;
  beforeTax?: string | null; total: string | null; notes: string; draft: boolean; fields?: SnapshotFields | null;
  /** A page without an invoice in it: the QR code's place is shown empty. */
  sample?: boolean;
}

const CLOSING: Record<TemplateSpec['closing'], string> = {
  business: 'Thank you for your business', trust: 'Thank you for your trust',
  partnership: 'Thank you for your partnership', choosing: 'Thank you for choosing us',
};
export const DISPLAY: Record<TemplateSpec['typography']['display'], string> = {
  cinzel: "'Cinzel Variable', 'Times New Roman', serif",
  playfair: "'Playfair Display Variable', Georgia, serif",
  nunito: "'Nunito Variable', ui-rounded, system-ui, sans-serif",
};
const NOTICE = 'Draft estimate, not a tax invoice, no payment obligation';
/** Terms this short sit beside the dates. Longer ones are printed with the notes. */
const SHORT_TERMS = 40;
/** Payment details this short sit beside the QR code. Longer ones are printed above the notes. */
const SHORT_PAYMENT = {lines: 6, characters: 240};
/** Page-width units one digit needs, for amounts too long for their place. The PDF measures its own font. */
const DIGIT = 0.6;
/** `size` in page-width units, or smaller when `text` would not fit in `room`. */
const fitted = (text: string, size: number, room: number): CSSProperties | undefined =>
  text.length * DIGIT * size > room ? {fontSize: (room / (text.length * DIGIT)).toFixed(2) + 'cqi'} : undefined;

/** Page-width shares. The server PDF picks the same first size, then a smaller one if a word still doesn't fit. */
export function nameSize(name: string, wordmark: boolean): string {
  const longest = Math.max(1, ...name.split(/\s+/).map(word => word.length));
  const steps = wordmark ? [[14, 4.6], [28, 3.8], [48, 3]] as const : [[14, 3.2], [28, 2.7], [48, 2.2]] as const;
  const size = steps.find(([limit]) => name.length <= limit)?.[1] ?? (wordmark ? 2.4 : 1.9);
  return Math.min(size, (wordmark ? 47 : 30) / (longest * 0.86)).toFixed(2) + 'cqi';
}

function Field({label, children}: {label: string; children: ReactNode}) {
  return <div className="pi-field"><dt>{label}</dt><dd>{children}</dd></div>;
}

/** "Net 30 days" reads as a period from the invoice date; anything else ("Due on receipt") stands alone. */
const termsNote = (terms: string) => !terms ? 'Thank you.'
  : /^net /i.test(terms) ? `Payment is due ${terms.toLowerCase()} from the invoice date.` : `Payment is ${terms.toLowerCase()}.`;

function Contact({party}: {party: Pick<Party, 'address' | 'email' | 'phone' | 'website' | 'tax_id'> | null | undefined}) {
  if (!party) return null;
  return <>{[party.address, party.email, party.phone, party.website, party.tax_id ? 'Tax ID ' + party.tax_id : '']
    .map((text, i) => text && <p key={i}>{text}</p>)}</>;
}

/** `background` is an object URL for a picture the Vayad service prepared; an <img> prints on every browser. */
export function PremiumInvoice({design, content, label, background = null}: {design: TemplateSpec; content: PremiumContent; label?: string; background?: string | null}) {
  const id = useId().replace(/:/g, '');
  const strength = backdropStrength(design), picture = strength ? background : null;
  const p = design.palette, s = content.seller;
  const mark = useLogoMark(s.logo);
  const reversed = mark?.light === true, field = fieldPath(design) !== '';
  const heading = headingInk(p);
  const style = {
    '--pi-ink': p.ink, '--pi-paper': p.paper, '--pi-primary': p.primary, '--pi-heading': heading, '--pi-metal': p.metal, '--pi-metal-light': p.metal_light, '--pi-rule': ruleInk(p),
    '--pi-on-primary': onColour(p.primary, p), '--pi-on-metal': onColour(p.metal, p), '--pi-display': DISPLAY[design.typography.display],
    '--pi-label-case': design.typography.labels === 'upper' ? 'uppercase' : 'none',
    '--pi-tracking': design.typography.tracking === 'wide' ? '.08em' : '.02em',
    '--pi-name-ink': reversed ? onColour(p.primary, p) : heading,
    '--pi-title-ink': field ? onColour(reversed ? p.secondary : p.primary, p) : reversed ? onColour(p.primary, p) : heading,
    '--pi-name': nameSize(s.name || 'Your business', !s.logo),
  } as CSSProperties;
  const methods = content.fields?.payment_methods ?? s.methods ?? [];
  const written = (content.fields?.payment_instructions ?? s.payment).trim();
  // The saved instructions repeat the payment methods as text; only different words are printed as well.
  const payment = methods.length && written === methodsText(methods) ? '' : written;
  const beside = !methods.length && payment.split('\n').length <= SHORT_PAYMENT.lines && payment.length <= SHORT_PAYMENT.characters;
  const shortTerms = content.terms.length <= SHORT_TERMS;
  const kind = content.draft ? 'Estimate' : 'Invoice';
  const customer = content.fields?.customer;

  return <article className={['pi', `pi-table-${design.table}`, `pi-totals-${design.totals}`, `pi-footer-${design.footer}`].join(' ')} style={style}
    aria-label={label ?? `${kind} ${content.number} from ${s.name || 'your business'}`}>
    {picture && <img className="pi-background" src={picture} alt="" style={strength < 1 ? {opacity: strength} : undefined}/>}
    <Artwork design={design} mark={mark} id={id} plain={picture !== null}/>
    {/* Printed straight on the page: a logo saved on white takes the colour of the paper. */}
    {s.logo && <img className="pi-logo" src={mark?.logo ?? s.logo} alt="" data-ground={reversed ? 'colour' : 'paper'}/>}

    <div className="pi-body">
      <header className="pi-head">
        {/* Without a logo the name is the mark, so it prints larger (owner direction). */}
        <div className={'pi-brand' + (s.logo ? '' : ' pi-wordmark')}><strong>{s.name || 'Your business'}</strong>{(s.tagline || s.category) && <small>{s.tagline || s.category}</small>}</div>
        <div className="pi-title"><h2>{kind}</h2>{content.number && <p className="pi-number">{content.number}</p>}{content.draft && <p>Draft, not a tax invoice</p>}</div>
      </header>

      <section className="pi-facts">
        <div className="pi-from"><h3>From</h3><strong>{s.name || 'Your business'}</strong>
          <Contact party={{address: s.address, email: s.email, phone: s.phone, website: s.website, tax_id: s.taxId}}/></div>
        <div className="pi-to"><h3>Bill to</h3><strong>{customer?.name || content.client || 'Client name'}</strong><Contact party={customer}/></div>
        <div className="pi-when"><h3>Details</h3><dl>
          <Field label={content.draft ? 'Estimate date' : 'Issue date'}>{content.issueDate ?? '—'}</Field>
          <Field label={content.draft ? 'Proposed due date' : 'Due date'}>{content.dueDate ?? '—'}</Field>
          {content.terms && shortTerms && <Field label="Terms">{content.terms}</Field>}
          {content.fields?.reference && <Field label="Reference">{content.fields.reference}</Field>}
        </dl></div>
      </section>

      <table className="pi-items">
        <thead><tr><th scope="col">No.</th><th scope="col">Description</th><th scope="col">Qty</th><th scope="col">Unit price</th><th scope="col">Amount{content.currency && ` (${content.currency})`}</th></tr></thead>
        <tbody>{content.lines.map((line, i) => <tr key={i}>
          <td>{i + 1}</td><td><span>{line.description || 'Item'}</span>{line.detail && <small>{line.detail}</small>}</td>
          <td style={fitted(line.quantity, 1.5, 6.4)}>{line.quantity}</td><td style={fitted(line.unitPrice, 1.5, 14.2)}>{line.unitPrice}</td><td style={fitted(line.amount, 1.5, 14.2)}>{line.amount}</td></tr>)}</tbody>
      </table>

      <section className="pi-sum">
        <Payment methods={methods} text={beside ? payment : ''} payment={payment} website={s.website} sample={content.sample === true} pictured={picture !== null}/>
        <dl className="pi-totals">
          {content.subtotal && <Field label={content.beforeTax != null ? 'Quoted subtotal' : 'Subtotal'}>{content.subtotal}</Field>}
          {content.discount && <Field label="Discount">{content.discount}</Field>}
          {content.beforeTax != null && <Field label="Subtotal before tax">{content.beforeTax}</Field>}
          {content.tax && <Field label={content.beforeTax != null ? 'Tax (included where marked)' : 'Tax'}>{content.tax}</Field>}
          <div className="pi-grand"><dt>{content.draft ? 'Estimate total' : 'Total due'}</dt><dd style={fitted(content.total ?? '', 3, 39)}>{content.total ?? '—'}</dd></div>
        </dl>
      </section>

      <section className="pi-notes">
        {!beside && payment && <div><h3>Payment details</h3><p>{payment}</p></div>}
        <div><h3>Notes &amp; terms</h3>
          {Object.entries(content.fields?.custom_fields ?? {}).map(([name, value]) => <p key={name}>{name}: {value}</p>)}
          {content.notes && <p>{content.notes}</p>}
          {content.fields?.policies && <p>{content.fields.policies}</p>}
          {content.terms && <p>{shortTerms ? termsNote(content.terms) : content.terms}</p>}
          {content.draft && <p className="pi-draft">{NOTICE}</p>}</div>
      </section>
    </div>

    <footer className="pi-closing">{CLOSING[design.closing]}</footer>
  </article>;
}
