import {PlayActions} from './PlayActions';
import {PlayCheckoutContext} from './usePlayCheckout';
import {StoreBilling} from './StoreBilling';
import {useContext, useState, type ReactNode} from 'react';
import {CalendarClock, Check, Palette, QrCode, ShieldCheck} from 'lucide-react';
import {AriesGlyph} from '../../components/ui/AriesBotIcon';
import {FoxChase} from '../../components/ui/FoxChase';
import {BackButton, PageBar} from '../../components/ui/PageBar';
import {Icon} from '../../components/ui/primitives';
import {backLabel, type Route} from '../../lib/router';
import {PlanComparison} from './PlanComparison';
import {PremiumDesigns} from './PremiumDesigns';
import './premium.css';

// Only the installed client with an approved catalog supplies store prices.
const PLANS = [
  {id: 'annual', name: 'Annual', period: 'Every 12 months'},
  {id: 'monthly', name: 'Monthly', period: 'Every month'},
] as const;
type PlanId = typeof PLANS[number]['id'];

const INCLUDED: ReadonlyArray<readonly [ReactNode, string, string]> = [
  [<Icon as={Palette} size={20}/>, 'Your brand on every page', 'Pick a design, then change its colors, headings and artwork.'],
  [<Icon as={QrCode} size={20}/>, 'Up to three ways to pay', 'Print QR codes and account details. Clients pay you directly.'],
  [<Icon as={CalendarClock} size={20}/>, 'Recurring invoices', 'Set a schedule. Each invoice waits for your check before you send it.'],
  [<AriesGlyph size={20}/>, 'Help from Aries', 'Start with a brief description and check the suggested line items.'],
];

export function Premium({onClose, onOpen}: {onClose: () => void; onOpen: (route: Route) => void}) {
  const checkout = useContext(PlayCheckoutContext);
  const [plan, setPlan] = useState<PlanId>('annual');
  return <section className="premium" aria-labelledby="premium-title" data-plan={plan}>
    <PageBar><BackButton label={backLabel({view: 'home'})} onClick={onClose}/><h1 id="premium-title">Vayad Premium</h1></PageBar>
    <div className="premium-hero">
      <FoxChase key={plan} moment="plan"/>
      <p className="premium-lead">Make each invoice yours. Plan the next one before it’s due.</p>
      <fieldset className="premium-plans" role="radiogroup" aria-label="Choose a plan">
        <legend className="visually-hidden">Choose a plan</legend>
        {PLANS.map(p => <label key={p.id} className="premium-plan">
          <input type="radio" name="billing-period" value={p.id} checked={plan === p.id} onChange={() => setPlan(p.id)}/>
          <span className="premium-plan-name">{p.name}</span>
          <span className="premium-check" aria-hidden="true">{plan === p.id && <Icon as={Check} size={14}/>}</span>
          {checkout?.prices && <strong className="premium-price">{checkout.prices[p.id]}</strong>}
          <span className="premium-period">{p.period}</span>
        </label>)}
      </fieldset>
      {checkout ? <PlayActions key={[checkout.revision,plan,checkout.prices?.[plan]].join('|')} plan={plan} checkout={checkout}/> : <>
      <p className="premium-safe"><Icon as={ShieldCheck} size={16}/><span>Plan preview only. No payment is taken.</span></p>
      <p className="premium-fine">Prices will appear here when subscriptions open.</p>
      </>}
    </div>
    <PlanComparison period={plan === 'annual' ? 'Annual' : 'Monthly'}/>
    <StoreBilling/>
    <section aria-labelledby="premium-features">
      <h2 id="premium-features">Inside Premium</h2>
      <ul className="premium-included">{INCLUDED.map(([glyph, title, text]) => <li key={title}>
        <span className="premium-included-icon" aria-hidden="true">{glyph}</span>
        <span><strong>{title}</strong><small>{text}</small></span>
      </li>)}</ul>
    </section>
    <PremiumDesigns/>
    <footer className="premium-links">
      <button type="button" className="link-button" onClick={() => onOpen({view: 'settings', section: 'terms-of-service'})}>Terms</button>
      <button type="button" className="link-button" onClick={() => onOpen({view: 'settings', section: 'privacy-policy'})}>Privacy</button>
    </footer>
  </section>;
}
