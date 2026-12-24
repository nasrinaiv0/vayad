import type {SnapshotFields} from '../../lib/snapshotFields';
import {PaperContact, PaperFields} from '../invoices/InvoicePaper';
import {useId, type CSSProperties, type ReactNode} from 'react';
import '@fontsource-variable/cinzel';
import '@fontsource-variable/playfair-display';
import './premium.css';
import {onColour, type Palette, type Shape, type TemplateSpec} from './spec';

/** Everything Vayad prints. The design never supplies text; it only shapes the page. */
export interface PremiumLine { description: string; detail: string; quantity: string; unitPrice: string; amount: string }
export interface PremiumSeller {
  name: string; tagline: string; category: string; email: string; phone: string; address: string; website: string; taxId: string;
  logo: string | null; bankName: string; accountName: string; accountNumber: string;
}
export interface PremiumContent {
  seller: PremiumSeller; client: string; number: string; issueDate: string | null; dueDate: string | null; terms: string;
  currency: string; lines: readonly PremiumLine[]; subtotal: string | null; discount: string | null; tax: string | null;
  beforeTax?: string | null; total: string | null; notes: string; draft: boolean; fields?: SnapshotFields | null;
}

const CLOSING: Record<TemplateSpec['closing'], string> = {
  business: 'Thank you for your business', trust: 'Thank you for your trust',
  partnership: 'Thank you for your partnership', choosing: 'Thank you for choosing us',
};
const DISPLAY: Record<TemplateSpec['typography']['display'], string> = {
  cinzel: "'Cinzel Variable', 'Times New Roman', serif",
  playfair: "'Playfair Display Variable', Georgia, serif",
  nunito: "'Nunito Variable', ui-rounded, system-ui, sans-serif",
};

/* ---- Vector artwork (page millimetres: 210 wide; top art 64 tall, bottom art 60 tall) ------------- */

const HEADER_BAND: Record<TemplateSpec['header'], string> = {
  full: 'M0 0H210V50H0Z', angled: 'M0 0H210V38L0 54Z', arched: 'M0 0H210V44Q105 62 0 44Z', none: '',
};
/** A centred brand reaches further right than the slope does, so its band stays under the whole line. */
const CENTRED_ANGLE = 'M0 0H210V46L0 54Z';
const RIBBON_ANGLE = 'M0 0H210V34C124 67 60 44 0 55Z'; // ends beneath the gold ribbon
function headerBand({header, layout, ornament}: TemplateSpec): string {
  const centred = layout === 'crest' || layout === 'frame';
  if (header !== 'angled' || !centred) return HEADER_BAND[header];
  return ornament === 'ribbon' ? RIBBON_ANGLE : CENTRED_ANGLE;
}
const FOOTER_BAND: Record<TemplateSpec['footer'], string> = {
  full: 'M0 40H210V60H0Z', angled: 'M0 48L210 34V60H0Z', wave: 'M0 44C50 32 90 56 140 44S200 36 210 42V60H0Z', line: '',
};

/** Centred layouts (crest, frame) frame the brand from both sides; side-logo layouts keep the left
 * and centre clear so ornaments never cross the business name. */
function TopOrnament({spec, metal, wordmark}: {spec: TemplateSpec; metal: string; wordmark: boolean}) {
  const p = spec.palette;
  const centred = spec.layout === 'crest' || spec.layout === 'frame';
  const banded = spec.header !== 'none';
  // The logo tile covers the fan's foot. A name alone would run through it, so the fan shrinks to a crown above.
  const share = wordmark ? 0.4 : 1;
  switch (spec.ornament) {
    case 'ribbon': return <>
      <path d="M0 0H96C70 18 38 30 0 36Z" fill={p.secondary} opacity=".55"/>
      <path d="M0 52C58 40 122 64 210 30V37C124 70 60 48 0 58Z" fill={metal}/>
      <path d="M124 0H210V22C186 13 152 6 124 0Z" fill={metal} opacity=".9"/>
      <path d="M150 0H210V10C190 6 168 3 150 0Z" fill={p.secondary} opacity=".7"/>
    </>;
    case 'deco': return <g fill="none" stroke={metal} strokeWidth=".6">
      {centred && [0, 1, 2, 3, 4, 5, 6].map(i => <path key={i} d={`M105 0L${105 + (i * 9 - 27) * share} ${22 * share}`} strokeWidth={wordmark ? 0.4 : 0.6}/>)}
      {centred && <path d={`M${105 - 19 * share} ${22 * share}Q105 ${34 * share} ${105 + 19 * share} ${22 * share}`} strokeWidth={wordmark ? 0.5 : 0.9}/>}
      <path d={centred ? 'M8 8H40M8 8V32M12 12H36M12 12V28M170 8H202M202 8V32M174 12H198M198 12V28' : 'M170 8H202M202 8V32M174 12H198M198 12V28'}/>
      {!centred && <path d="M178 0L202 24M188 0L202 14" strokeWidth=".4"/>}
    </g>;
    case 'botanical': return <g fill={metal}>
      {centred && [0, 1, 2, 3, 4].map(i => <path key={i} transform={`translate(${8 + i * 6} ${30 - i * 5}) rotate(${-35 + i * 9})`} d="M0 0Q5 -5 10 0Q5 4 0 0Z"/>)}
      {[0, 1, 2, 3, 4].map(i => <path key={i} transform={`translate(${202 - i * 6} ${30 - i * 5}) rotate(${215 - i * 9})`} d="M0 0Q5 -5 10 0Q5 4 0 0Z"/>)}
      <path d={centred ? 'M6 34C18 24 28 14 36 4M204 34C192 24 182 14 174 4' : 'M204 34C192 24 182 14 174 4'} fill="none" stroke={metal} strokeWidth=".5"/>
    </g>;
    case 'geometric': return banded ? <>
      <path d="M132 0H210V48Z" fill={p.secondary} opacity=".75"/>
      <path d="M168 0H210V26Z" fill={metal}/>
      <path d="M0 0H44L0 30Z" fill={p.secondary} opacity=".5"/>
      <path d="M120 0L210 58" stroke={metal} strokeWidth=".5" fill="none"/>
    </> : <>
      <path d="M182 0H210V22Z" fill={p.secondary} opacity=".85"/>
      <path d="M196 0H210V11Z" fill={metal}/>
      <path d="M168 0L210 30" stroke={metal} strokeWidth=".45" fill="none"/>
    </>;
    case 'wave': return <>
      <path d="M0 40C40 54 80 28 120 40S190 52 210 36V0H0Z" fill={p.secondary} opacity=".45"/>
      <path d="M0 47C44 60 86 34 128 46S192 56 210 44" fill="none" stroke={metal} strokeWidth="1.2"/>
    </>;
    case 'none': return null;
  }
}

function BottomOrnament({spec, metal}: {spec: TemplateSpec; metal: string}) {
  const p = spec.palette;
  switch (spec.ornament) {
    case 'ribbon': return <path d="M0 36C70 50 140 22 210 38V42C140 27 70 54 0 40Z" fill={metal}/>;
    case 'deco': return <path d="M20 36H190M30 33H180" stroke={metal} strokeWidth=".5" fill="none"/>;
    case 'botanical': return <g fill={metal}>{[0, 1, 2].map(i => <path key={i} transform={`translate(${184 + i * 7} ${42 - i}) rotate(${200 + i * 12})`} d="M0 0Q5 -5 10 0Q5 4 0 0Z"/>)}</g>;
    case 'geometric': return <path d="M0 60L0 30L48 60Z" fill={p.secondary} opacity=".6"/>;
    case 'wave': return <path d="M0 40C50 28 92 52 140 40S198 30 210 38" fill="none" stroke={metal} strokeWidth="1"/>;
    case 'none': return null;
  }
}

/** Shapes behind the text stay a hint. The server PDF uses the same value. */
const WATERMARK = 0.12;

function paint(ink: Shape['fill'] | undefined, palette: Palette, metal: string): string {
  if (!ink || ink === 'none') return 'none';
  return ink === 'metal' ? metal : palette[ink];
}

/** Generated shapes, each confined to its zone box (0-100 units), coloured by palette slot only. */
function Shapes({shapes, zone, palette, metal, box}: {shapes: readonly Shape[]; zone: Shape['zone']; palette: Palette; metal: string; box: [number, number, number, number]}) {
  const own = shapes.filter(s => s.zone === zone);
  if (!own.length) return null;
  return <svg x={box[0]} y={box[1]} width={box[2]} height={box[3]} viewBox="0 0 100 100" preserveAspectRatio="none" overflow="hidden">
    {own.map((s, i) => <path key={i} d={s.d} fill={paint(s.fill, palette, metal)} stroke={paint(s.stroke, palette, metal)}
      strokeWidth={s.stroke_width ?? 0} vectorEffect="non-scaling-stroke" opacity={(s.opacity ?? 1) * (zone === 'watermark' ? WATERMARK : 1)}/>)}
  </svg>;
}

function MetalGradient({id, palette}: {id: string; palette: Palette}) {
  return <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stopColor={palette.metal}/><stop offset=".45" stopColor={palette.metal_light}/>
    <stop offset=".7" stopColor={palette.metal}/><stop offset="1" stopColor={palette.metal_light}/>
  </linearGradient>;
}

/** Long business names print smaller, as they do in the server PDF. */
const nameSize = (name: string, wordmark: boolean) => wordmark
  ? name.length > 48 ? '3.4cqi' : name.length > 24 ? '4.4cqi' : '5.6cqi'
  : name.length > 48 ? '2.8cqi' : name.length > 24 ? '3.4cqi' : '4cqi';

/* ---- Page ----------------------------------------------------------------------------------------- */

function Field({label, children}: {label: string; children: ReactNode}) {
  return <div className="pi-field"><dt>{label}</dt><dd>{children}</dd></div>;
}

/** "Net 30 days" reads as a period from the invoice date; anything else ("Due on receipt") stands alone. */
const termsNote = (terms: string) => !terms ? 'Thank you.'
  : /^net /i.test(terms) ? `Payment is due ${terms.toLowerCase()} from the invoice date.` : `Payment is ${terms.toLowerCase()}.`;

/** `background` is an object URL for a picture the Vayad service prepared; an <img> prints on every browser. */
export function PremiumInvoice({design, content, label, background = null}: {design: TemplateSpec; content: PremiumContent; label?: string; background?: string | null}) {
  const ids = useId().replace(/:/g, '');
  const p = design.palette;
  const metal = `url(#m${ids})`;
  const shapes = design.shapes ?? [];
  const banded = design.header !== 'none';
  const onBand = onColour(p.primary, p);
  const s = content.seller;
  const style = {
    '--pi-ink': p.ink, '--pi-paper': p.paper, '--pi-primary': p.primary, '--pi-secondary': p.secondary,
    '--pi-metal': p.metal, '--pi-metal-light': p.metal_light, '--pi-on-primary': onColour(p.primary, p),
    '--pi-on-secondary': onColour(p.secondary, p), '--pi-display': DISPLAY[design.typography.display],
    '--pi-label-case': design.typography.labels === 'upper' ? 'uppercase' : 'none',
    '--pi-tracking': design.typography.tracking === 'wide' ? '0.16em' : '0.04em',
    '--pi-head-ink': banded ? onBand : p.ink, '--pi-name': nameSize(s.name, !s.logo),
  } as CSSProperties;
  const classes = ['pi', `pi-${design.layout}`, `pi-table-${design.table}`, `pi-totals-${design.totals}`, `pi-footer-${design.footer}`, banded ? 'pi-banded' : 'pi-plain',
    ...(banded && design.ornament === 'ribbon' ? ['pi-under-ribbon'] : [])];

  return <article className={classes.join(' ')} style={style} aria-label={label ?? `${content.draft ? 'Estimate' : 'Invoice'} ${content.number} from ${s.name || 'your business'}`}>
    {background && <img className="pi-background" src={background} alt=""/>}
    <svg className="pi-art pi-art-top" viewBox="0 0 210 64" preserveAspectRatio="none" aria-hidden="true">
      <defs><MetalGradient id={`m${ids}`} palette={p}/></defs>
      {banded && <path d={headerBand(design)} fill={p.primary}/>}
      {design.layout === 'frame' && <rect x="5" y="5" width="200" height="200" fill="none" stroke={metal} strokeWidth=".8"/>}
      <TopOrnament spec={design} metal={metal} wordmark={!s.logo}/>
      <Shapes shapes={shapes} zone="header" palette={p} metal={metal} box={[0, 0, 210, 64]}/>
      <Shapes shapes={shapes} zone="corner_tl" palette={p} metal={metal} box={[0, 0, 60, 60]}/>
    </svg>
    <svg className="pi-art pi-art-mark" viewBox="0 0 100 100" aria-hidden="true">
      <defs><MetalGradient id={`w${ids}`} palette={p}/></defs>
      <Shapes shapes={shapes} zone="watermark" palette={p} metal={`url(#w${ids})`} box={[0, 0, 100, 100]}/>
    </svg>
    <svg className="pi-art pi-art-bottom" viewBox="0 0 210 60" preserveAspectRatio="none" aria-hidden="true">
      <defs><MetalGradient id={`b${ids}`} palette={p}/></defs>
      {FOOTER_BAND[design.footer] && <path d={FOOTER_BAND[design.footer]} fill={p.primary}/>}
      {design.footer === 'line' && <path d="M14 46H196" stroke={`url(#b${ids})`} strokeWidth=".6" fill="none"/>}
      <BottomOrnament spec={design} metal={`url(#b${ids})`}/>
      <Shapes shapes={shapes} zone="footer" palette={p} metal={`url(#b${ids})`} box={[0, 0, 210, 60]}/>
      <Shapes shapes={shapes} zone="corner_br" palette={p} metal={`url(#b${ids})`} box={[150, 0, 60, 60]}/>
    </svg>

    <div className="pi-body">
      <header className="pi-head">
        {s.logo && <img className="pi-logo" src={s.logo} alt=""/>}
        {/* Without a logo the name is the mark, so it prints larger (owner direction). */}
        <div className={'pi-brand' + (s.logo ? '' : ' pi-wordmark')}><strong>{s.name || 'Your business'}</strong>{s.tagline && <small>{s.tagline}</small>}</div>
      </header>

      <section className="pi-title">
        <div><h2>{content.draft ? 'Estimate' : 'Invoice'}</h2>{s.category && <p>{s.category}</p>}</div>
        <dl className="pi-meta">
          <Field label={content.draft ? 'Estimate ref.' : 'Invoice no.'}>{content.number}</Field>
          <Field label={content.draft ? 'Estimate date' : 'Issue date'}>{content.issueDate ?? '—'}</Field>
          <Field label={content.draft ? 'Proposed due date' : 'Due date'}>{content.dueDate ?? '—'}</Field>
          {content.terms && <Field label="Terms">{content.terms}</Field>}
        </dl>
      </section>

      <section className="pi-parties">
        <div><h3>From</h3><strong>{s.name || 'Your business'}</strong>
          {s.address && <p className="pi-address">{s.address}</p>}
          {s.phone && <p>{s.phone}</p>}{s.email && <p>{s.email}</p>}{s.website && <p>{s.website}</p>}
          {s.taxId && <p>TIN {s.taxId}</p>}</div>
        <div><h3>Bill to</h3><strong>{content.client || 'Client name'}</strong><PaperContact party={content.fields?.customer}/></div>
      </section>

      <table className="pi-items">
        <thead><tr><th scope="col">No.</th><th scope="col">Description</th><th scope="col">Qty</th><th scope="col">Unit price</th><th scope="col">Amount ({content.currency})</th></tr></thead>
        <tbody>{content.lines.map((line, i) => <tr key={i}>
          <td>{i + 1}</td><td><span>{line.description || 'Item'}</span>{line.detail && <small>{line.detail}</small>}</td>
          <td>{line.quantity}</td><td>{line.unitPrice}</td><td>{line.amount}</td></tr>)}</tbody>
      </table>

      <section className="pi-sum">
        <div className="pi-motto" aria-hidden="true"><span/><span/><span/></div>
        <dl className="pi-totals">
          {content.subtotal && <Field label={content.beforeTax != null ? 'Quoted subtotal' : 'Subtotal'}>{content.subtotal}</Field>}
          {content.discount && <Field label="Discount">{content.discount}</Field>}
          {content.beforeTax != null && <Field label="Subtotal before tax">{content.beforeTax}</Field>}
          {content.tax && <Field label={content.beforeTax != null ? 'Tax (included where marked)' : 'Tax'}>{content.tax}</Field>}
          <div className="pi-grand"><dt>{content.draft ? 'Estimate total' : 'Total due'}</dt><dd>{content.total ?? '—'}</dd></div>
        </dl>
      </section>

      <section className="pi-panels">
        {(s.bankName || s.accountNumber) && <div><h3>Payment details</h3><dl className="pi-bank">
          {s.bankName && <Field label="Bank">{s.bankName}</Field>}
          {s.accountName && <Field label="Account name">{s.accountName}</Field>}
          {s.accountNumber && <Field label="Account no.">{s.accountNumber}</Field>}</dl></div>}
        <div><h3>Notes &amp; terms</h3>{content.notes && <p>{content.notes}</p>}
          {content.terms && <p>{termsNote(content.terms)}</p>}
          {content.fields && <PaperFields fields={content.fields}/>}
          {content.draft && <p className="pi-draft">Draft estimate · not a tax invoice · no payment obligation</p>}</div>
      </section>
    </div>

    <footer className="pi-closing">{CLOSING[design.closing]}</footer>
  </article>;
}
