import {useState} from 'react';
import {Bot, CalendarClock, Check, Palette, ShieldCheck, X} from 'lucide-react';
import {Aries} from '../../Aries';
import {Bone} from '../../components/ui/Skeletons';
import {Icon, type IconType} from '../../components/ui/primitives';
import type {Route} from '../../lib/router';
import {SAMPLE, useDesignCollection} from '../design/collection';
import {PremiumInvoice} from '../design/PremiumInvoice';
import {PlanGlass, PremiumLight} from './PremiumLight';
import './premium.css';

// Comparison only. Prices, trial rules and purchasing require a configured billing service.
const PLANS = [
  {id: 'annual', name: 'Annual', period: 'Every 12 months'},
  {id: 'monthly', name: 'Monthly', period: 'Every month'},
] as const;
type PlanId = typeof PLANS[number]['id'];

const INCLUDED: ReadonlyArray<readonly [IconType, string, string]> = [
  [Palette, 'Your brand on every page', 'Choose a layout and pair it with your logo and colours.'],
  [CalendarClock, 'Recurring drafts', 'Set a schedule and review each draft before sharing it.'],
  [Bot, 'Help from Aries', 'Start with a brief description and check the suggested line items.'],
];

export function Premium({onClose, onOpen}: {onClose: () => void; onOpen: (route: Route) => void}) {
  const [plan, setPlan] = useState<PlanId>('annual');
  const collection = useDesignCollection();
  return <section className="premium" aria-labelledby="premium-title" data-plan={plan}>
    <header className="premium-hero">
      <PremiumLight/>
      <div className="premium-stage">
        <button type="button" className="icon-button premium-close" aria-label="Close" onClick={onClose}><Icon as={X} size={20}/></button>
        <Aries className="premium-aries" motion="tease"/>
      </div>
      <h1 id="premium-title">Vayad <span>Premium</span></h1>
      <p className="premium-lead">Make each invoice yours. Plan the next one before it’s due.</p>
      <fieldset className="premium-plans" role="radiogroup" aria-label="Choose a plan">
        <legend className="visually-hidden">Choose a plan</legend>
        {PLANS.map(p => <label key={p.id} className="premium-plan">
          <input type="radio" name="billing-period" value={p.id}
            checked={plan === p.id} onChange={() => setPlan(p.id)}/>
          <PlanGlass/>
          <span className="premium-plan-name">{p.name}</span>
          <span className="premium-check" aria-hidden="true">{plan === p.id && <Icon as={Check} size={14}/>}</span>
          <span className="premium-period">{p.period}</span>
        </label>)}
      </fieldset>
      <p className="premium-safe"><Icon as={ShieldCheck} size={16}/><span>Plan preview only. No payment is taken.</span></p>
      <p className="premium-fine">Prices will appear here when subscriptions open.</p>
    </header>
    <div className="premium-body">
      <section aria-labelledby="premium-features">
        <h2 id="premium-features" className="premium-section">Inside Premium</h2>
        <ul className="premium-included">{INCLUDED.map(([glyph, title, text]) => <li key={title}>
          <span className="premium-included-icon"><Icon as={glyph} size={20}/></span>
          <span><strong>{title}</strong><small>{text}</small></span>
        </li>)}</ul>
      </section>
      <section className="premium-gallery" aria-labelledby="premium-gallery-title">
        <div className="premium-gallery-head">
          <h2 id="premium-gallery-title" className="premium-section">Premium invoice designs</h2>
          {collection.status === 'ready' && <span>{collection.designs.length} designs</span>}
        </div>
        {collection.status === 'unavailable'
          ? <p className="muted-note">Design previews are unavailable right now. You can still browse designs in Templates.</p>
          : <ul className="premium-gallery-row" aria-label="Invoice designs" aria-busy={collection.status === 'loading'}>
            {collection.status === 'loading'
              ? [0, 1, 2, 3].map(i => <li key={i} aria-hidden="true"><Bone w="100%" h={180} r={10}/></li>)
              : collection.designs.map(design => <li key={design.name}>
                <PremiumInvoice design={design} content={SAMPLE} label={`${design.name} invoice design, sample`}/>
                <strong>{design.name}</strong>
              </li>)}
          </ul>}
        <p className="fine-print">Previews use a fictional business.</p>
      </section>
      <footer className="premium-links">
        <button type="button" className="link-button" onClick={() => onOpen({view: 'settings', section: 'terms-of-service'})}>Terms</button>
        <button type="button" className="link-button" onClick={() => onOpen({view: 'settings', section: 'privacy-policy'})}>Privacy</button>
      </footer>
    </div>
  </section>;
}
