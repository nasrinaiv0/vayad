import type {FormEvent, ReactNode} from 'react';
import {Building, Check, ImagePlus, Plus, Trash, UserRound} from 'lucide-react';
import {Icon} from '../../components/ui/primitives';
import {BUSINESS_TYPES, CATEGORIES, type BusinessProfile, type UseType} from '../../lib/profile';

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
    <StepHeading title="How will you use Vayad?" lead="We'll tailor your invoices and create a premium design for you."/>
    <div className="use-choices" role="radiogroup" aria-label="How you will use Vayad">
      {choice('business', Building, 'For a business', 'Logo, business details and branded invoices')}
      {choice('personal', UserRound, 'For personal use', 'Freelance work, side projects or one-off bills')}
    </div>
  </>;
}

export function IdentityStep({profile, set, logoUrl, message, onLogo, onRemoveLogo, onNext}: {
  profile: BusinessProfile; set: Set; logoUrl: string | null; message: string; onLogo: (file: File | undefined) => void; onRemoveLogo: () => void; onNext: () => void;
}) {
  const business = profile.use === 'business';
  return <>
    <StepHeading title={business ? 'Your business' : 'Your details'} lead="Vayad prints these on your invoices itself; they are never sent to the design service."/>
    <Form onNext={onNext}>
      {business && <div className="logo-field">
        {logoUrl ? <img src={logoUrl} alt="Business logo"/> : <span className="logo-empty" aria-hidden="true"><Icon as={ImagePlus} size={24}/></span>}
        <label className="button secondary">{profile.logo ? 'Change logo' : 'Upload logo'}<input type="file" accept="image/png" className="visually-hidden" onChange={e => onLogo(e.target.files?.[0])}/></label>
        {profile.logo ? <button type="button" className="icon-button" aria-label="Remove logo" onClick={onRemoveLogo}><Icon as={Trash} size={18}/></button>
          : <small className="logo-hint">PNG, up to 2 MB</small>}
      </div>}
      <label className="field"><span className="field-label">{business ? 'Business name' : 'Your name'}</span>
        <input required maxLength={80} autoComplete={business ? 'organization' : 'name'} value={profile.name} onChange={e => set('name', e.target.value)}/></label>
      {business && <div className="ob-pair">
        <label className="field"><span className="field-label">Business type</span><select value={profile.businessType} onChange={e => set('businessType', e.target.value)}><option value="">Choose…</option>{BUSINESS_TYPES.map(t => <option key={t}>{t}</option>)}</select></label>
        <label className="field"><span className="field-label">Category</span><select value={profile.category} onChange={e => set('category', e.target.value as BusinessProfile['category'])}>{CATEGORIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}</select></label>
      </div>}
      {message && <p role="alert" className="field-error">{message}</p>}
    </Form>
  </>;
}

export function ContactStep({profile, set, onNext}: {profile: BusinessProfile; set: Set; onNext: () => void}) {
  const business = profile.use === 'business';
  return <>
    <StepHeading title="How clients reach you" lead="Shown on every invoice so clients can contact you and pay on time."/>
    <Form onNext={onNext}>
      <div className="ob-pair">
        <label className="field"><span className="field-label">Email</span><input type="email" maxLength={254} autoComplete="email" value={profile.email} onChange={e => set('email', e.target.value)}/></label>
        <label className="field"><span className="field-label">Contact number</span><input type="tel" maxLength={32} autoComplete="tel" value={profile.phone} onChange={e => set('phone', e.target.value)}/></label>
      </div>
      <label className="field"><span className="field-label">{business ? 'Business address' : 'Address'}</span><textarea rows={2} maxLength={240} autoComplete="street-address" value={profile.address} onChange={e => set('address', e.target.value)}/></label>
    </Form>
  </>;
}

export function DetailsStep({profile, set, onNext}: {profile: BusinessProfile; set: Set; onNext: () => void}) {
  return <>
    <StepHeading title="A few finishing touches" lead="All optional. Add them now or later from Settings."/>
    <Form onNext={onNext}>
      <label className="field"><span className="field-label">Tagline <small>optional</small></span><input maxLength={60} value={profile.tagline} onChange={e => set('tagline', e.target.value)} placeholder="Strategy · Operations · Growth"/></label>
      <div className="ob-pair">
        <label className="field"><span className="field-label">Website <small>optional</small></span><input type="url" maxLength={120} value={profile.website} onChange={e => set('website', e.target.value)} placeholder="https://"/></label>
        <label className="field"><span className="field-label">TIN <small>optional</small></span><input maxLength={32} value={profile.taxId} onChange={e => set('taxId', e.target.value)}/></label>
      </div>
    </Form>
  </>;
}

export function PaymentStep({profile, set, onNext}: {profile: BusinessProfile; set: Set; onNext: () => void}) {
  return <>
    <StepHeading title="Where clients pay you" lead="Optional. Printed in the payment panel of your invoices."/>
    <Form onNext={onNext}>
      <div className="ob-pair">
        <label className="field"><span className="field-label">Bank</span><input maxLength={60} value={profile.bankName} onChange={e => set('bankName', e.target.value)}/></label>
        <label className="field"><span className="field-label">Account name</span><input maxLength={80} value={profile.accountName} onChange={e => set('accountName', e.target.value)}/></label>
      </div>
      <label className="field"><span className="field-label">Account number</span><input maxLength={40} inputMode="numeric" value={profile.accountNumber} onChange={e => set('accountNumber', e.target.value)}/></label>
    </Form>
  </>;
}

export interface ClientRow { key: number; name: string; email: string }
/** Three rows fit one screen on the smallest phones; more can be added from Clients later. */
export const MAX_CLIENT_ROWS = 3;

export function ClientsStep({signedIn, rows, setRows, message}: {signedIn: boolean; rows: ClientRow[]; setRows: (update: (rows: ClientRow[]) => ClientRow[]) => void; message: string}) {
  const edit = (key: number, patch: Partial<ClientRow>) => setRows(all => all.map(r => r.key === key ? {...r, ...patch} : r));
  return <>
    <StepHeading title="Add your clients" lead={signedIn ? 'Add the people you bill most. You can add more later.' : 'Sign in to keep clients across devices. You can add them later.'}/>
    {signedIn && <ul className="client-rows">{rows.map((c, i) => <li key={c.key}>
      <input aria-label={`Client ${i + 1} name`} placeholder={`Client ${i + 1} name`} maxLength={120} value={c.name} onChange={e => edit(c.key, {name: e.target.value})}/>
      <input aria-label={`Client ${i + 1} email`} placeholder="Email (optional)" type="email" maxLength={254} value={c.email} onChange={e => edit(c.key, {email: e.target.value})}/>
    </li>)}</ul>}
    {signedIn && rows.length < MAX_CLIENT_ROWS && <button type="button" className="button ghost ob-add" onClick={() => setRows(all => [...all, {key: Date.now(), name: '', email: ''}])}><Icon as={Plus} size={18}/>Add another</button>}
    {message && <p role="alert" className="field-error">{message}</p>}
  </>;
}
