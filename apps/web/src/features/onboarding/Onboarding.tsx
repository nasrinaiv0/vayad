import {useEffect, useState} from 'react';
import type {User} from '@supabase/supabase-js';
import {ChevronLeft, X} from 'lucide-react';
import {Icon} from '../../components/ui/primitives';
import {useToast} from '../../components/ui/Toast';
import {postJson} from '../../lib/api';
import {draftLogoBlob, prepareDraftLogo, useDraftLogoUrl} from '../../lib/draftLogo';
import {emptyProfile, useProfile, type BusinessProfile, type UseType} from '../../lib/profile';
import {useSound} from '../../lib/sound';
import {workspace} from '../../utils/supabase/client';
import {isDesignSet, logoColours, type DesignBrief, type TemplateSpec} from '../design/spec';
import {DesignStep, DoneStep, type Designs} from './DesignStep';
import {MascotHero, type Mood} from './MascotHero';
import {ClientsStep, ContactStep, DetailsStep, FORM_ID, IdentityStep, MAX_CLIENT_ROWS, PaymentStep, UseStep, type ClientRow} from './steps';
import './onboarding.css';
import {PanelSkeleton} from '../../components/ui/Skeletons';

export {previewContent} from './preview';

type Step = 'use' | 'identity' | 'contact' | 'details' | 'payment' | 'clients' | 'design' | 'done';
/** One screen per step, never scrolled: anything that would not fit moved to a step of its own. */
const flowFor = (use: UseType): readonly Step[] => use === 'business'
  ? ['use', 'identity', 'contact', 'details', 'payment', 'clients', 'design', 'done']
  : ['use', 'identity', 'contact', 'payment', 'clients', 'design', 'done'];
const STYLES: ReadonlyArray<DesignBrief['style']> = ['classic', 'modern', 'bold', 'minimal'];
/** What Aries does on arrival at each step (approved rig motions only). */
const ARRIVAL: Record<Step, Mood> = {use: 'welcome', identity: 'think', contact: 'nod', details: 'tease', payment: 'invoice', clients: 'wave', design: 'think', done: 'paid'};

interface FlowProps { user: User | null; onDone: () => void }

/** Waits for the saved profile so a reload never starts blank and overwrites it. */
export function Onboarding(props: FlowProps) {
  const {state} = useProfile();
  if (state.status === 'loading') return <section className="onboarding" aria-label="Loading your details"><div className="ob-stage"><PanelSkeleton label="Loading your details" rows={4}/></div></section>;
  return <OnboardingFlow {...props} existing={state.profile}/>;
}

function OnboardingFlow({user, onDone, existing}: FlowProps & {existing: BusinessProfile | null}) {
  const {save} = useProfile();
  const toast = useToast();
  const sound = useSound();
  const [use, setUse] = useState<UseType | null>(existing?.use ?? null);
  const [step, setStep] = useState<Step>(existing ? 'identity' : 'use');
  const [direction, setDirection] = useState<1 | -1>(1);
  const [profile, setProfile] = useState<BusinessProfile>(existing ?? emptyProfile('business'));
  const [clients, setClients] = useState<ClientRow[]>([{key: 0, name: '', email: ''}]);
  const [designs, setDesigns] = useState<Designs>({status: 'idle'});
  const [style, setStyle] = useState(0);
  const [chosen, setChosen] = useState<TemplateSpec | null>(existing?.design ?? null);
  const [reaction, setReaction] = useState<{step: Step; mood: Mood; n: number} | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof BusinessProfile>(key: K, value: BusinessProfile[K]) => setProfile(p => ({...p, [key]: value}));
  // The production CSP allows blob: images only, so the stored PNG is shown through an object URL.
  const logoUrl = useDraftLogoUrl(profile.logo);
  const flow = flowFor(use ?? profile.use);
  const index = flow.indexOf(step);

  useEffect(() => {
    if (step !== 'design') return undefined;
    const controller = new AbortController();
    setDesigns({status: 'loading'});
    sound('loading');
    const brief: DesignBrief = {use: profile.use, category: profile.category, style: STYLES[style % STYLES.length] ?? 'classic', palette_hint: profile.brandColours, count: 3};
    postJson('/api/v1/designs/generate', brief, isDesignSet, controller.signal)
      .then(result => { setDesigns({status: 'ready', set: result}); setChosen(current => current ?? result.designs[0] ?? null); sound('pop'); })
      .catch((error: unknown) => { if (!controller.signal.aborted) setDesigns({status: 'error', message: error instanceof Error ? error.message : 'Designs are unavailable'}); });
    return () => controller.abort();
  }, [step, style, profile.use, profile.category, profile.brandColours, sound]);

  function go(next: Step | undefined, dir: 1 | -1) {
    if (!next) return;
    setDirection(dir);
    setMessage('');
    setStep(next);
  }
  const forward = () => { sound('advance'); go(flow[index + 1], 1); };
  const back = () => { sound('back'); if (index > 0 && step !== 'done') go(flow[index - 1], -1); else onDone(); };
  const react = (mood: Mood) => setReaction(r => ({step, mood, n: (r?.n ?? 0) + 1}));

  function choose(value: UseType) {
    sound('select');
    react('nod');
    setUse(value);
    setProfile(p => ({...emptyProfile(value), ...(p.use === value ? p : {}), use: value,
      category: value === 'personal' ? 'personal' : p.category === 'personal' ? 'consulting' : p.category}));
  }

  async function addLogo(file: File | undefined) {
    if (!file) return;
    setMessage('');
    try {
      const logo = await prepareDraftLogo(file);
      setProfile(p => ({...p, logo}));
      sound('pop');
      react('wave');
      const colours = await logoColours(draftLogoBlob(logo)).catch(() => []);
      setProfile(p => ({...p, brandColours: colours}));
    } catch (error) {
      react('concern');
      setMessage(error instanceof Error ? error.message : 'This image could not be used.');
    }
  }

  const named = clients.filter(c => c.name.trim());
  async function saveClients() {
    if (!named.length || !user || !workspace) { forward(); return; }
    setBusy(true);
    const {error} = await workspace.from('workspace_clients').insert(named.map(c => ({id: crypto.randomUUID(), name: c.name.trim().slice(0, 120), email: c.email.trim().slice(0, 254)})));
    setBusy(false);
    if (error) { react('concern'); setMessage('Clients could not be saved. You can add them later from Clients.'); return; }
    forward();
  }

  async function finish() {
    if (!chosen) return;
    setBusy(true);
    const result = await save({...profile, design: chosen});
    setBusy(false);
    // The flow ends on the celebration; anything short of a full save is reported as a toast that outlives it.
    if (user && result.cloud === 'failed') toast(result.device === 'saved' ? 'Saved on this device only. Your account copy was not updated; finish again later to sync it.'
      : 'Your details could not be saved. Check your connection and finish again.', result.device === 'saved' ? 'info' : 'error');
    else if (result.device === 'failed') toast(result.cloud === 'saved' ? 'Saved to your account. This browser could not keep a device copy.'
      : 'This browser could not save your details. Sign in to keep them in your account.', result.cloud === 'saved' ? 'info' : 'error');
    sound('celebrate');
    go('done', 1);
  }

  const footer = (() => {
    switch (step) {
      case 'use': return <button type="button" className="button primary ob-continue" disabled={!use} onClick={forward}>Continue</button>;
      case 'clients': return <button type="button" className="button primary ob-continue" disabled={busy} onClick={() => void saveClients()}>{user && named.length ? 'Save clients' : 'Choose later'}</button>;
      case 'design': return <button type="button" className="button primary ob-continue" disabled={!chosen || busy || designs.status !== 'ready'} onClick={() => void finish()}>Use this design</button>;
      case 'done': return <button type="button" className="button primary ob-continue" onClick={() => { sound('advance'); onDone(); }}>Start invoicing</button>;
      default: return <button type="submit" form={FORM_ID} className="button primary ob-continue">Continue</button>;
    }
  })();
  const mood = reaction?.step === step ? reaction.mood : step === 'design' && designs.status === 'ready' ? 'tease' : ARRIVAL[step];

  return <section className="onboarding" data-step={step} aria-labelledby="onboarding-title">
    <div className="ob-bar">
      <button type="button" className="icon-button settings-back" aria-label={index > 0 && step !== 'done' ? 'Back' : 'Close'} onClick={back}><Icon as={index > 0 && step !== 'done' ? ChevronLeft : X} size={23}/></button>
      <ol className="onboarding-steps" aria-label={`Step ${Math.min(index + 1, flow.length - 1)} of ${flow.length - 1}`}>
        {flow.slice(0, -1).map((s, i) => <li key={s} className={i <= index ? 'done' : ''}/>)}
      </ol>
      {step === 'use' && <button type="button" className="ob-skip" onClick={onDone}>Skip for now</button>}
    </div>
    <MascotHero mood={mood} replay={reaction?.n ?? 0} celebrate={step === 'done'}/>
    <div className="ob-stage" key={step} data-direction={direction > 0 ? 'forward' : 'back'}>
      {step === 'use' && <UseStep use={use} onChoose={choose}/>}
      {step === 'identity' && <IdentityStep profile={profile} set={set} logoUrl={logoUrl} message={message} onLogo={file => void addLogo(file)}
        onRemoveLogo={() => setProfile(p => ({...p, logo: '', brandColours: []}))} onNext={forward}/>}
      {step === 'contact' && <ContactStep profile={profile} set={set} onNext={forward}/>}
      {step === 'details' && <DetailsStep profile={profile} set={set} onNext={forward}/>}
      {step === 'payment' && <PaymentStep profile={profile} set={set} onNext={forward}/>}
      {step === 'clients' && <ClientsStep signedIn={!!user} rows={clients} setRows={update => setClients(rows => update(rows).slice(0, MAX_CLIENT_ROWS))} message={message}/>}
      {step === 'design' && <DesignStep profile={profile} logoUrl={logoUrl} designs={designs} chosen={chosen}
        onChoose={d => { sound('tap'); react('nod'); setChosen(d); }} onMore={() => { sound('tap'); setStyle(s => s + 1); }} onRetry={() => setStyle(s => s + STYLES.length)}/>}
      {step === 'done' && <DoneStep profile={profile} design={chosen} logoUrl={logoUrl}/>}
    </div>
    <div className="ob-footer">{footer}</div>
  </section>;
}
