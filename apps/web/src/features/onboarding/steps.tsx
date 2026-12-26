import {useState, type FormEvent, type ReactNode} from 'react';
import {ArrowDown, Building, Check, ImagePlus, Trash, Type, UserRound} from 'lucide-react';
import {Glide} from '../../components/ui/Glide';
import {Icon} from '../../components/ui/primitives';
import {usePremiumDesigns} from '../../lib/entitlement';
import {BUSINESS_TYPES, CATEGORIES, type BusinessProfile, type UseType} from '../../lib/profile';
import {BankFields} from '../payments/BankFields';
import {PaymentMethods} from '../payments/PaymentMethods';
import {TermsPicker} from '../terms/TermsPicker';
import {TERMS_EXAMPLE} from '../terms/terms';
import {More} from './More';

/** Steps that collect fields share one form id, so the floating Continue button submits them. */
export const FORM_ID = 'onboarding-form';
type Set = <K extends keyof BusinessProfile>(key: K, value: BusinessProfile[K]) => void;

export function StepHeading({title, lead}: {title: string; lead: ReactNode}) {
  return <div className="ob-heading"><h1 id="onboarding-title">{title}</h1><p className="onboarding-lead">{lead}</p></div>;
}

function Form({onNext, children}: {onNext: () => void; children: ReactNode}) {
  return <form id={FORM_ID} className="ob-form" onSubmit={(e: FormEvent) => { e.preventDefault(); onNext(); }}>{children}</form>;
}

export function UseStep({use, onChoose}: {use: UseType | null; onChoose: (use: UseType) => void}) {
  const choice = (value: UseType, icon: typeof Building, title: string, detail: string) =>
    <button type="button" role="radio" aria-checked={use === value} className="use-choice" onClick={() => onChoose(value)}>
      <span className="use-icon"><Icon as={icon} size={24}/></span>
      <span className="use-text"><strong>{title}</strong><small>{detail}</small></span>
      <span className="use-check" aria-hidden="true"><Icon as={Check} size={16}/></span>
    </button>;
  return <>
    <StepHeading title="How will you use Vayad?" lead="Choose the details you want on your invoices."/>
    <div className="use-choices" role="radiogroup" aria-label="How you will use Vayad">
      {choice('business', Building, 'For a business', 'Logo, business details and branded invoices')}
      {choice('personal', UserRound, 'For personal use', 'Freelance work, side projects or one-off bills')}
      <Glide to="chosen"/>
    </div>
  </>;
}

/** Every invoice carries a mark (owner direction): the person's logo, or their name when they have none. */
export function IdentityStep({profile, set, logoUrl, message, onLogo, onRemoveLogo, onNext}: {
  profile: BusinessProfile; set: Set; logoUrl: string | null; message: string; onLogo: (file: File | undefined) => void; onRemoveLogo: () => void; onNext: () => void;
}) {
  const business = profile.use === 'business';
  const [named, setNamed] = useState(!profile.logo && profile.name.trim() !== '');
  const [missing, setMissing] = useState(false);
  const marked = profile.logo !== '' || named;
  return <>
    <StepHeading title={business ? 'Your business' : 'Your details'} lead="Your logo or name tops every invoice."/>
    <Form onNext={() => { if (marked) onNext(); else setMissing(true); }}>
      <div className="logo-field">
        {logoUrl ? <img src={logoUrl} alt={business ? 'Business logo' : 'Your logo'}/> : <span className="logo-empty" aria-hidden="true"><Icon as={named ? Type : ImagePlus} size={24}/></span>}
        <label className="button secondary">{profile.logo ? 'Change logo' : 'Upload logo'}<input type="file" accept="image/png" className="visually-hidden" onChange={e => onLogo(e.target.files?.[0])}/></label>
        {profile.logo ? <button type="button" className="icon-button" aria-label="Remove logo" onClick={onRemoveLogo}><Icon as={Trash} size={18}/></button>
          : <button type="button" className="button secondary" aria-pressed={named} onClick={() => { setNamed(!named); setMissing(false); }}>{named && <Icon as={Check} size={17}/>}Use name</button>}
      </div>
      <label className="field"><span className="field-label">{business ? 'Business name' : 'Your name'}
        {!profile.name.trim() && <ArrowDown size={16} className="name-pointer" aria-hidden="true"/>}</span>
        <input required pattern=".*\S.*" maxLength={80} autoComplete={business ? 'organization' : 'name'} value={profile.name} onChange={e => set('name', e.target.value)}/></label>
      {business && <div className="ob-pair">
        <label className="field"><span className="field-label">Business type</span><select value={profile.businessType} onChange={e => set('businessType', e.target.value)}><option value="">Choose a type</option>{BUSINESS_TYPES.map(t => <option key={t}>{t}</option>)}</select></label>
        <label className="field"><span className="field-label">Category</span><select value={profile.category} onChange={e => set('category', e.target.value as BusinessProfile['category'])}>{CATEGORIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}</select></label>
      </div>}
      {(message || (missing && !marked)) && <p role="alert" className="field-error">{message || 'Upload your logo, or choose Use name.'}</p>}
    </Form>
  </>;
}

export function ContactStep({profile, set, onNext}: {profile: BusinessProfile; set: Set; onNext: () => void}) {
  const business = profile.use === 'business';
  return <>
    <StepHeading title="How clients reach you" lead="Optional. Shown on every invoice."/>
    <Form onNext={onNext}>
      <div className="ob-pair ob-pair-long">
        <label className="field"><span className="field-label">Email</span><input type="email" maxLength={254} autoComplete="email" value={profile.email} onChange={e => set('email', e.target.value)}/></label>
        <label className="field"><span className="field-label">Contact number</span><input type="tel" maxLength={32} autoComplete="tel" value={profile.phone} onChange={e => set('phone', e.target.value)}/></label>
      </div>
      <label className="field"><span className="field-label">{business ? 'Business address' : 'Address'}</span><textarea rows={2} maxLength={240} autoComplete="street-address" value={profile.address} onChange={e => set('address', e.target.value)}/></label>
      <More title="Website, tax number and tagline" filled={[profile.website, profile.taxId, profile.tagline].some(Boolean)}>
        <div className="ob-pair ob-pair-long">
          <label className="field"><span className="field-label">Website</span><input type="url" maxLength={120} value={profile.website} onChange={e => set('website', e.target.value)} placeholder="https://example.com"/></label>
          <label className="field"><span className="field-label">Tax number (TIN)</span><input maxLength={32} value={profile.taxId} onChange={e => set('taxId', e.target.value)}/></label>
        </div>
        <label className="field"><span className="field-label">Tagline</span><input maxLength={60} value={profile.tagline} onChange={e => set('tagline', e.target.value)} placeholder="Web design"/></label>
      </More>
    </Form>
  </>;
}

/** Bank details belong to every plan. Payment methods with QR codes come with Premium. The owner's terms print under both. */
export function PaymentStep({profile, set, onNext}: {profile: BusinessProfile; set: Set; onNext: () => void}) {
  const premium = usePremiumDesigns();
  const [picking, setPicking] = useState(false);
  const bank = <BankFields profile={profile} onChange={set}/>;
  return <>
    <StepHeading title="How clients pay you" lead={premium ? 'Optional. Up to three ways, printed on every invoice.' : 'Optional. Printed on every invoice.'}/>
    <Form onNext={onNext}>
      {premium ? <>
        <PaymentMethods profile={profile} onChange={methods => set('paymentMethods', methods)}/>
        <More title="Bank details" filled={!profile.paymentMethods.length && [profile.bankName, profile.accountName, profile.accountNumber].some(Boolean)}>
          <p className="field-hint">Printed while you have no payment methods.</p>{bank}</More>
      </> : <>{bank}<p className="field-hint">Premium adds QR codes and more ways to pay.</p></>}
      <More title="Terms and policies" filled={profile.policies !== ''}>
        <label className="field"><span className="field-label">Your wording</span>
          <textarea rows={3} maxLength={1000} value={profile.policies} placeholder={TERMS_EXAMPLE} onChange={e => set('policies', e.target.value)}/></label>
        <button type="button" className="button secondary ob-add" onClick={() => setPicking(true)}>Choose ready-made terms</button>
      </More>
    </Form>
    <TermsPicker open={picking} onClose={() => setPicking(false)} value={profile.policies} onUse={text => set('policies', text)}/>
  </>;
}
