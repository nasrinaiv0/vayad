import {useId, useState} from 'react';
import {Bot, CalendarClock, Check, FileText, Globe, Layers, Palette, ShieldCheck, Sparkles, Wand2, X} from 'lucide-react';
import {Aries} from '../../Aries';
import {Icon, Toggle, type IconType} from '../../components/ui/primitives';
import type {Route} from '../../lib/router';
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
  [Bot, 'Aries AI', 'Describe the work in your own words; Aries prepares the draft for your review.'],
];

export function Premium({onClose, onOpen}: {onClose: () => void; onOpen: (route: Route) => void}) {
  const [plan, setPlan] = useState<PlanId>('annual');
  const plansLabel = useId();
  return <section className="premium" aria-labelledby="premium-title">
    <div className="premium-hero">
      <button type="button" className="icon-button premium-close" aria-label="Close" onClick={onClose}><Icon as={X} size={20}/></button>
      <div className="premium-sheets" aria-hidden="true">
        <span className="premium-sheet back"><b>INVOICE</b><i/><i/><i/><em/></span>
        <span className="premium-sheet front"><b>INVOICE</b><i/><i/><i/><i/><em/></span>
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
