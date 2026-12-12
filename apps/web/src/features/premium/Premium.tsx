import {useEffect, useId, useState, type CSSProperties} from 'react';
import {Bot, CalendarClock, Check, FileText, Globe, Layers, Palette, ShieldCheck, Sparkles, Wand2, X} from 'lucide-react';
import {Aries} from '../../Aries';
import {Bone} from '../../components/ui/Skeletons';
import {Icon, Toggle, type IconType} from '../../components/ui/primitives';
import {getJson, isObject} from '../../lib/api';
import type {Route} from '../../lib/router';
import {PremiumInvoice, type PremiumContent} from '../design/PremiumInvoice';
import {isTemplateSpec, type TemplateSpec} from '../design/spec';
import './premium.css';

/*
 * Vayad Premium. Billing (App Store, Google Play or web payments) and entitlements are not connected,
 * so this screen previews the offer: plans can be compared, but nothing can be bought, started or
 * charged here. Prices are set by the owner below; until then each plan says so plainly.
 */

/** Owner-set prices. Fill `price` (and optionally `note`) when billing is approved; null shows "Price announced soon". */
const PLANS = [
  {id: 'annual', name: 'Annual', price: null as string | null, period: 'per year', note: null as string | null, badge: 'Best value'},
  {id: 'monthly', name: 'Monthly', price: null as string | null, period: 'per month', note: 'Cancel anytime', badge: null as string | null},
] as const;
type PlanId = typeof PLANS[number]['id'];

const CHIPS: ReadonlyArray<readonly [IconType, string]> = [
  [Palette, 'Premium invoice designs'], [Wand2, 'Your own AI design'], [Bot, 'Aries AI'], [Layers, 'Unlimited drafts'],
  [Globe, '160+ currencies'], [CalendarClock, 'Recurring drafts'], [FileText, 'Multi-page PDFs'], [Sparkles, 'Brand colours'],
];

const INCLUDED: ReadonlyArray<readonly [IconType, string, string]> = [
  [Palette, 'Every premium design', 'Luxury, corporate and creative invoice designs, with your logo and colours.'],
  [Wand2, 'A design made for you', 'Answer a few questions and Vayad creates an invoice design for your brand.'],
  [Bot, 'Aries AI', 'Draft on your device and choose whether to use optional AI help for preset questions.'],
];

/** Fictional sample business shown inside every preview. */
const SAMPLE: PremiumContent = {
  seller: {name: 'Lumen Studio', tagline: 'Design & brand', category: 'Creative studio', email: 'hello@lumen.example', phone: '',
    address: 'Makati City', website: '', taxId: '', logo: null, bankName: '', accountName: '', accountNumber: ''},
  client: 'Harbor & Co.', number: 'INV-0142', issueDate: 'Dec 8, 2026', dueDate: 'Jan 7, 2027', terms: 'Net 30 days', currency: 'PHP',
  lines: [
    {description: 'Brand identity', detail: 'Logo, palette and type', quantity: '1', unitPrice: '₱48,000.00', amount: '₱48,000.00'},
    {description: 'Website design', detail: 'Five pages', quantity: '5', unitPrice: '₱6,500.00', amount: '₱32,500.00'},
    {description: 'Strategy session', detail: 'Half day', quantity: '2', unitPrice: '₱4,000.00', amount: '₱8,000.00'},
  ],
  subtotal: '₱88,500.00', discount: null, tax: null, total: '₱88,500.00', notes: '', draft: false,
};

type Collection = {status: 'loading'} | {status: 'ready'; designs: TemplateSpec[]} | {status: 'unavailable'};
const isCollection = (v: unknown): v is {designs: TemplateSpec[]} =>
  isObject(v) && Array.isArray(v.designs) && v.designs.length > 0 && v.designs.every(isTemplateSpec);

function useDesignCollection(): Collection {
  const [state, setState] = useState<Collection>({status: 'loading'});
  useEffect(() => {
    const controller = new AbortController();
    getJson('/api/v1/designs/collection', isCollection, controller.signal)
      .then(r => setState({status: 'ready', designs: r.designs}))
      .catch(() => { if (!controller.signal.aborted) setState({status: 'unavailable'}); });
    return () => controller.abort();
  }, []);
  return state;
}

export function Premium({onClose, onOpen}: {onClose: () => void; onOpen: (route: Route) => void}) {
  const [plan, setPlan] = useState<PlanId>('annual');
  const plansLabel = useId();
  const collection = useDesignCollection();
  const designs = collection.status === 'ready' ? collection.designs : [];
  return <section className="premium" aria-labelledby="premium-title">
    <div className="premium-hero">
      <button type="button" className="icon-button premium-close" aria-label="Close" onClick={onClose}><Icon as={X} size={20}/></button>
      {/* Real premium designs drift behind the title and fade into the page. Decorative: the gallery below is the accessible preview. */}
      <div className="premium-backdrop" aria-hidden="true" inert>
        {designs.length >= 3 ? designs.slice(0, 3).map((design, i) => <div className="premium-float" key={design.name} style={{'--i': i} as CSSProperties}>
          <PremiumInvoice design={design} content={SAMPLE} label={design.name}/>
        </div>) : [0, 1, 2].map(i => <div className="premium-float is-placeholder" key={i} style={{'--i': i} as CSSProperties}/>)}
      </div>
      <Aries className="premium-aries" motion="tease"/>
      <div className="premium-brand">
        <img src="/branding/original/stores/google-play-512.png" alt="" width={44} height={44}/>
        <h1 id="premium-title">Vayad <span className="premium-pill">Premium</span></h1>
      </div>
      <p className="premium-lead">Invoices that look as good as your work, made faster with Aries.</p>
    </div>

    <div className="premium-marquee" aria-label="Included features">
      {[0, 1].map(row => <div className="premium-track" data-row={row} key={row}>
        {/* The list is repeated once so the scroll loops seamlessly; the copy is hidden from assistive technology. */}
        {[0, 1].map(copy => <ul key={copy} aria-hidden={copy === 1 || undefined}>
          {CHIPS.slice(row * 4, row * 4 + 4).map(([glyph, label]) =>
            <li key={label} className="premium-chip"><Icon as={glyph} size={15}/>{label}</li>)}
        </ul>)}
      </div>)}
    </div>

    <section className="premium-gallery" aria-labelledby="premium-gallery-title">
      <div className="premium-gallery-head">
        <h2 id="premium-gallery-title" className="premium-section">Premium invoice designs</h2>
        {collection.status === 'ready' && <span className="premium-count">{designs.length} designs</span>}
      </div>
      {collection.status === 'unavailable'
        ? <p className="muted-note">Design previews are unavailable right now. You can still browse designs in Templates.</p>
        : <ul className="premium-gallery-row" tabIndex={0} aria-label="Premium invoice designs, scroll sideways for more">
          {collection.status === 'loading'
            ? [0, 1, 2].map(i => <li key={i} className="premium-design" aria-hidden="true"><span className="premium-design-paper skeleton-paper"><Bone h={260} r={10}/></span><Bone w="60%" h={12}/></li>)
            : designs.map(design => <li key={design.name} className="premium-design">
              <span className="premium-design-paper"><PremiumInvoice design={design} content={SAMPLE} label={`${design.name} invoice design, sample`}/></span>
              <strong>{design.name}</strong>
              <small>{design.layout.charAt(0).toUpperCase() + design.layout.slice(1)} layout</small>
            </li>)}
        </ul>}
      <p className="fine-print">Previews use a fictional business. Your logo, colours and details appear on your own invoices.</p>
    </section>

    <div className="premium-body">
      <h2 className="premium-section">Everything in Vayad Premium</h2>
      <ul className="premium-included">{INCLUDED.map(([glyph, title, text]) => <li key={title}>
        <span className="premium-included-icon"><Icon as={glyph} size={18}/></span>
        <span><strong>{title}</strong><small>{text}</small></span>
      </li>)}</ul>

      <div className="card premium-reminder">
        <span><strong>Free trial reminder</strong><small>We’ll remind you before a trial ends, once subscriptions open.</small></span>
        <Toggle label="Free trial reminder" checked={false} disabled onChange={() => undefined}/>
      </div>

      <p className="visually-hidden" id={plansLabel}>Choose a plan</p>
      <div className="premium-plans" role="radiogroup" aria-labelledby={plansLabel}>
        {PLANS.map(p => <button type="button" role="radio" key={p.id} aria-checked={plan === p.id} className="premium-plan" onClick={() => setPlan(p.id)}>
          {p.badge && <span className="premium-badge">{p.badge}</span>}
          <span className="premium-plan-name">{p.name}</span>
          <span className={'premium-plan-price' + (p.price ? '' : ' is-pending')}>{p.price ?? 'Price announced soon'}</span>
          {p.price && <span className="premium-plan-period">{p.period}</span>}
          {p.note && <span className="premium-plan-note">{p.note}</span>}
          <span className="premium-check" aria-hidden="true"><Icon as={Check} size={14}/></span>
        </button>)}
      </div>

      <button type="button" className="button primary block premium-cta" disabled>Subscriptions open soon</button>
      <p className="premium-safe"><Icon as={ShieldCheck} size={16}/>No payment is taken. Nothing can be bought in this version.</p>
      <p className="premium-fine">Plans, prices and any free trial will be shown here before you can subscribe. Subscriptions will renew until cancelled, and you can cancel in your store or account settings.</p>
      <p className="premium-links">
        <button type="button" className="link-button" onClick={() => onOpen({view: 'settings', section: 'terms-of-service'})}>Terms</button>
        <span aria-hidden="true">·</span>
        <button type="button" className="link-button" onClick={() => onOpen({view: 'settings', section: 'privacy-policy'})}>Privacy</button>
      </p>
    </div>
  </section>;
}
