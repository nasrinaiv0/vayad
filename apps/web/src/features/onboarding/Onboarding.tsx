import {useEffect, useState, type FormEvent} from 'react';
import type {User} from '@supabase/supabase-js';
import {Building, ChevronLeft, ImagePlus, Plus, Trash, UserRound, X} from 'lucide-react';
import {AriesGlyph} from '../../components/ui/AriesBotIcon';
import {Icon} from '../../components/ui/primitives';
import {postJson} from '../../lib/api';
import {prepareDraftLogo, useDraftLogoUrl} from '../../lib/draftLogo';
import {BUSINESS_TYPES, CATEGORIES, categorySubtitle, emptyProfile, useProfile, type BusinessProfile, type UseType} from '../../lib/profile';
import {workspace} from '../../utils/supabase/client';
import {PremiumInvoice, type PremiumContent} from '../design/PremiumInvoice';
import {isDesignSet, logoColours, type DesignBrief, type DesignSet, type TemplateSpec} from '../design/spec';
import './onboarding.css';

type Step = 'use' | 'details' | 'clients' | 'design';
const STEPS: readonly Step[] = ['use', 'details', 'clients', 'design'];
type Designs = {status: 'idle' | 'loading'} | {status: 'error'; message: string} | {status: 'ready'; set: DesignSet};
const STYLES: ReadonlyArray<DesignBrief['style']> = ['classic', 'modern', 'bold', 'minimal'];
interface ClientRow { key: number; name: string; email: string }

/** Sample content for design previews: the user's own details, illustrative items. */
export function previewContent(profile: BusinessProfile, logoUrl: string | null): PremiumContent {
  return {
    seller: {
      name: profile.name, tagline: profile.tagline, category: categorySubtitle(profile.category), email: profile.email,
      phone: profile.phone, address: profile.address, website: profile.website, taxId: profile.taxId, logo: logoUrl,
      bankName: profile.bankName, accountName: profile.accountName, accountNumber: profile.accountNumber,
    },
    client: 'Your client', number: 'INV-0001', issueDate: 'Today', dueDate: 'In 30 days', terms: 'Net 30 days', currency: 'PHP',
    lines: [
      {description: 'Signature service', detail: 'Your items appear here', quantity: '1', unitPrice: '12,000.00', amount: '12,000.00'},
      {description: 'Add-on package', detail: 'Quantities and prices you enter', quantity: '2', unitPrice: '1,500.00', amount: '3,000.00'},
    ],
    subtotal: '15,000.00', discount: null, tax: null, total: 'PHP 15,000.00', notes: '', draft: true,
  };
}

export function Onboarding({user, onDone}: {user: User | null; onDone: () => void}) {
  const {state, save} = useProfile();
  const existing = state.status === 'ready' ? state.profile : null;
  const [step, setStep] = useState<Step>(existing ? 'details' : 'use');
  const [profile, setProfile] = useState<BusinessProfile>(existing ?? emptyProfile('business'));
  const [clients, setClients] = useState<ClientRow[]>([{key: 0, name: '', email: ''}]);
  const [designs, setDesigns] = useState<Designs>({status: 'idle'});
  const [style, setStyle] = useState(0);
  const [chosen, setChosen] = useState<TemplateSpec | null>(existing?.design ?? null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof BusinessProfile>(key: K, value: BusinessProfile[K]) => setProfile(p => ({...p, [key]: value}));
  const business = profile.use === 'business';
  // The production CSP allows blob: images only, so the stored PNG is shown through an object URL.
  const logoUrl = useDraftLogoUrl(profile.logo);

  useEffect(() => {
    if (step !== 'design') return undefined;
    const controller = new AbortController();
    setDesigns({status: 'loading'});
    const brief: DesignBrief = {use: profile.use, category: profile.category, style: STYLES[style % STYLES.length] ?? 'classic', palette_hint: profile.brandColours, count: 3};
    postJson('/api/v1/designs/generate', brief, isDesignSet, controller.signal)
      .then(result => { setDesigns({status: 'ready', set: result}); setChosen(current => current ?? result.designs[0] ?? null); })
      .catch((error: unknown) => { if (!controller.signal.aborted) setDesigns({status: 'error', message: error instanceof Error ? error.message : 'Designs are unavailable'}); });
    return () => controller.abort();
  }, [step, style, profile.use, profile.category, profile.brandColours]);

  function choose(use: UseType) {
    setProfile(p => ({...emptyProfile(use), ...(p.use === use ? p : {}), use, category: use === 'personal' ? 'personal' : p.category === 'personal' ? 'consulting' : p.category}));
    setStep('details');
  }

  async function addLogo(file: File | undefined) {
    if (!file) return;
    setMessage('');
    try {
      const logo = await prepareDraftLogo(file);
      setProfile(p => ({...p, logo}));
      const colours = await logoColours(logo).catch(() => []);
      setProfile(p => ({...p, brandColours: colours}));
    } catch (error) { setMessage(error instanceof Error ? error.message : 'This image could not be used.'); }
  }

  async function saveClients() {
    const rows = clients.filter(c => c.name.trim());
    if (!rows.length || !user || !workspace) { setStep('design'); return; }
    setBusy(true);
    const {error} = await workspace.from('workspace_clients').insert(rows.map(c => ({id: crypto.randomUUID(), name: c.name.trim().slice(0, 120), email: c.email.trim().slice(0, 254)})));
    setBusy(false);
    if (error) { setMessage('Clients could not be saved. You can add them later from Clients.'); return; }
    setStep('design');
  }

  async function finish() {
    if (!chosen) return;
    setBusy(true);
    const result = await save({...profile, design: chosen});
    setBusy(false);
    if (result === 'device-only' && user) setMessage('Saved on this device. It will sync when the connection returns.');
    onDone();
  }

  const index = STEPS.indexOf(step);
  const back = () => index > 0 ? setStep(STEPS[index - 1]!) : onDone();

  return <section className="onboarding" aria-labelledby="onboarding-title">
    <div className="onboarding-bar">
      <button type="button" className="icon-button settings-back" aria-label={index > 0 ? 'Back' : 'Close'} onClick={back}><Icon as={index > 0 ? ChevronLeft : X} size={23}/></button>
      <ol className="onboarding-steps" aria-label={`Step ${index + 1} of ${STEPS.length}`}>{STEPS.map((s, i) => <li key={s} className={i <= index ? 'done' : ''}/>)}</ol>
    </div>

    {step === 'use' && <div className="onboarding-panel">
      <h1 id="onboarding-title">How will you use Vayad?</h1>
      <p className="onboarding-lead">We'll tailor your invoices and create a premium design for you.</p>
      <div className="use-choices">
        <button type="button" className="use-choice" onClick={() => choose('business')}><Icon as={Building} size={26}/><strong>For a business</strong><small>Logo, business details and branded invoices</small></button>
        <button type="button" className="use-choice" onClick={() => choose('personal')}><Icon as={UserRound} size={26}/><strong>For personal use</strong><small>Freelance work, side projects or one-off bills</small></button>
      </div>
      <button type="button" className="button ghost block" onClick={onDone}>Skip for now</button>
    </div>}

    {step === 'details' && <form className="onboarding-panel" onSubmit={(e: FormEvent) => { e.preventDefault(); setStep('clients'); }}>
      <h1 id="onboarding-title">{business ? 'Tell us about your business' : 'Your details'}</h1>
      <p className="onboarding-lead">These appear on your invoices. Vayad prints them itself; they are never sent to the design service.</p>
      {business && <div className="logo-field">
        {logoUrl ? <img src={logoUrl} alt="Business logo"/> : <span className="logo-empty" aria-hidden="true"><Icon as={ImagePlus} size={26}/></span>}
        <label className="button secondary">{profile.logo ? 'Change logo' : 'Upload logo'}<input type="file" accept="image/png,image/jpeg,image/webp" className="visually-hidden" onChange={e => void addLogo(e.target.files?.[0])}/></label>
        {profile.logo && <button type="button" className="icon-button" aria-label="Remove logo" onClick={() => setProfile(p => ({...p, logo: '', brandColours: []}))}><Icon as={Trash} size={18}/></button>}
      </div>}
      <div className="form-grid">
        <label className="field wide"><span className="field-label">{business ? 'Business name' : 'Your name'}</span><input required maxLength={80} autoComplete="organization" value={profile.name} onChange={e => set('name', e.target.value)}/></label>
        {business && <>
          <label className="field"><span className="field-label">Business type</span><select value={profile.businessType} onChange={e => set('businessType', e.target.value)}><option value="">Choose…</option>{BUSINESS_TYPES.map(t => <option key={t}>{t}</option>)}</select></label>
          <label className="field"><span className="field-label">Category</span><select value={profile.category} onChange={e => set('category', e.target.value as BusinessProfile['category'])}>{CATEGORIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}</select></label>
          <label className="field wide"><span className="field-label">Tagline <small>optional</small></span><input maxLength={60} value={profile.tagline} onChange={e => set('tagline', e.target.value)} placeholder="Strategy · Operations · Growth"/></label>
        </>}
        <label className="field"><span className="field-label">Email</span><input type="email" maxLength={254} autoComplete="email" value={profile.email} onChange={e => set('email', e.target.value)}/></label>
        <label className="field"><span className="field-label">Contact number</span><input type="tel" maxLength={32} autoComplete="tel" value={profile.phone} onChange={e => set('phone', e.target.value)}/></label>
        <label className="field wide"><span className="field-label">{business ? 'Business address' : 'Address'}</span><textarea rows={2} maxLength={240} autoComplete="street-address" value={profile.address} onChange={e => set('address', e.target.value)}/></label>
        {business && <>
          <label className="field"><span className="field-label">Website <small>optional</small></span><input type="url" maxLength={120} value={profile.website} onChange={e => set('website', e.target.value)} placeholder="https://"/></label>
          <label className="field"><span className="field-label">TIN <small>optional</small></span><input maxLength={32} value={profile.taxId} onChange={e => set('taxId', e.target.value)}/></label>
        </>}
      </div>
      <details className="payment-details"><summary>Payment details <small>optional</small></summary><div className="form-grid">
        <label className="field"><span className="field-label">Bank</span><input maxLength={60} value={profile.bankName} onChange={e => set('bankName', e.target.value)}/></label>
        <label className="field"><span className="field-label">Account name</span><input maxLength={80} value={profile.accountName} onChange={e => set('accountName', e.target.value)}/></label>
        <label className="field wide"><span className="field-label">Account number</span><input maxLength={40} inputMode="numeric" value={profile.accountNumber} onChange={e => set('accountNumber', e.target.value)}/></label>
      </div></details>
      {message && <p role="alert" className="field-error">{message}</p>}
      <button className="button primary block">Continue</button>
    </form>}

    {step === 'clients' && <div className="onboarding-panel">
      <h1 id="onboarding-title">Add your clients</h1>
      <p className="onboarding-lead">{user ? 'Add the people you bill most. You can always add more later.' : 'Sign in to keep clients across devices. You can add them later.'}</p>
      {user && <ul className="client-rows">{clients.map((c, i) => <li key={c.key}>
        <label className="field"><span className="field-label">Client {i + 1} name</span><input maxLength={120} value={c.name} onChange={e => setClients(rows => rows.map(r => r.key === c.key ? {...r, name: e.target.value} : r))}/></label>
        <label className="field"><span className="field-label">Email</span><input type="email" maxLength={254} value={c.email} onChange={e => setClients(rows => rows.map(r => r.key === c.key ? {...r, email: e.target.value} : r))}/></label>
      </li>)}</ul>}
      {user && clients.length < 5 && <button type="button" className="button ghost" onClick={() => setClients(rows => [...rows, {key: Date.now(), name: '', email: ''}])}><Icon as={Plus} size={18}/>Add another</button>}
      {message && <p role="alert" className="field-error">{message}</p>}
      <div className="button-row stretch">
        <button type="button" className="button secondary" onClick={() => setStep('design')}>Choose later</button>
        {user && <button type="button" className="button primary" disabled={busy} onClick={() => void saveClients()}>Save clients</button>}
      </div>
    </div>}

    {step === 'design' && <div className="onboarding-panel wide">
      <h1 id="onboarding-title">Your premium invoice design</h1>
      <p className="onboarding-lead">Only your category{profile.brandColours.length ? ' and logo colours are' : ' is'} used to create designs. Vayad adds your details and items; the design itself stays locked.</p>
      {designs.status === 'loading' && <div className="design-gallery" aria-busy="true">{[0, 1, 2].map(i => <div key={i} className="design-card skeleton-card"/>)}</div>}
      {designs.status === 'error' && <p role="alert" className="field-error">{designs.message} <button type="button" className="button ghost" onClick={() => setStyle(s => s + STYLES.length)}>Try again</button></p>}
      {designs.status === 'ready' && <>
        <div className="design-gallery" role="radiogroup" aria-label="Invoice designs">{designs.set.designs.map(d => <button type="button" role="radio" key={d.name}
          aria-checked={chosen?.name === d.name} className="design-card" onClick={() => setChosen(d)}>
          <PremiumInvoice design={d} content={previewContent(profile, logoUrl)} label={`${d.name} design preview`}/>
          <span className="design-name">{d.name}</span></button>)}</div>
        <p className="design-source"><AriesGlyph size={16}/>{designs.set.note}</p>
      </>}
      {message && <p role="status" className="field-hint">{message}</p>}
      <div className="button-row stretch">
        <button type="button" className="button secondary" disabled={designs.status === 'loading'} onClick={() => setStyle(s => s + 1)}>More styles</button>
        <button type="button" className="button primary" disabled={!chosen || busy} onClick={() => void finish()}>Use this design</button>
      </div>
    </div>}
  </section>;
}
