import {useEffect, useState} from 'react';
import type {User} from '@supabase/supabase-js';
import {ChevronLeft, X} from 'lucide-react';
import {Icon} from '../../components/ui/primitives';
import {useToast} from '../../components/ui/Toast';
import {usePlanRequest} from '../../lib/planRequest';
import {draftLogoBlob, prepareDraftLogo, useDraftLogoUrl} from '../../lib/draftLogo';
import {emptyProfile, useProfile, type BusinessProfile, type UseType} from '../../lib/profile';
import {useSound} from '../../lib/sound';
import {useWorkspaceData} from '../../lib/workspace';
import {assertPersonalSession} from '../../lib/personalRecords';
import {workspace} from '../../utils/supabase/client';
import {fitsWithLogo} from '../design/background';
import {isDesignSet, logoColours, type DesignBrief, type TemplateSpec} from '../design/spec';
import {StepGuide, type Step} from './StepGuide';
import {SetupProgress} from '../account/SignInCelebration';
import {DesignStep, DoneStep, type Designs} from './DesignStep';
import {MascotHero, type Mood} from './MascotHero';
import {ClientsStep, ContactStep, DetailsStep, FORM_ID, IdentityStep, MAX_CLIENT_ROWS, newClient, PaymentStep, UseStep, type ClientRow} from './steps';
import './onboarding.css';
import {PanelSkeleton} from '../../components/ui/Skeletons';

export {previewContent} from './preview';

/** One screen per step, with an accessible scroll area on smaller screens. */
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
  const request = usePlanRequest();
  const {save} = useProfile();
  const toast = useToast();
  const sound = useSound();
  const [use, setUse] = useState<UseType | null>(existing?.use ?? null);
  const [step, setStep] = useState<Step>(existing ? 'identity' : 'use');
  const [direction, setDirection] = useState<1 | -1>(1);
  const [profile, setProfile] = useState<BusinessProfile>(existing ?? emptyProfile('business'));
  const [clients, setClients] = useState<ClientRow[]>(() => [newClient()]);
  const [designs, setDesigns] = useState<Designs>({status: 'idle'});
  const [style, setStyle] = useState(0);
  // Built-in designs by default. AI runs only for the request the person asked for.
  const [ai, setAi] = useState(false);
  const {capabilities} = useWorkspaceData();
  const offersAi = capabilities?.ai_designs_configured === true;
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
    const brief: DesignBrief = {use: profile.use, category: profile.category, style: STYLES[style % STYLES.length] ?? 'classic', palette_hint: profile.brandColours, count: 3, description: '', use_ai: ai};
    request('/api/v1/designs/generate',isDesignSet,controller.signal,brief)
      .then(result => { setDesigns({status: 'ready', set: result}); setChosen(current => result.designs.find(d => d.name === current?.name) ?? result.designs[0] ?? null); sound('pop'); })
      .catch((error: unknown) => { if (!controller.signal.aborted) setDesigns({status: 'error', message: error instanceof Error ? error.message : 'Designs are unavailable'}); });
    return () => controller.abort();
  }, [step, style, ai, profile.use, profile.category, profile.brandColours, sound, request]);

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
      if (!fitsWithLogo(profile.background, logo)) throw new Error('This logo is too detailed to use with your page background. Try a simpler PNG.');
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

  const pending = clients.filter(c => !c.saved && c.name.trim());
  async function saveClients() {
    if (busy) return;
    if (!pending.length || !user || !workspace) { forward(); return; }
    setBusy(true);
    setMessage('');
    const signal = AbortSignal.timeout(15000);
    try {
      const token = await assertPersonalSession(user.id, signal);
      const records = pending.map(c => ({id:c.id, name:c.name.trim(), email:c.email.trim()}));
      const {error} = await workspace.from('workspace_clients')
        .upsert(records, {onConflict:'id', ignoreDuplicates:true})
        .setHeader('Authorization', 'Bearer ' + token).abortSignal(signal);
      if (error) throw error;
      await assertPersonalSession(user.id, signal);
      setClients(rows => rows.map(c => records.some(row => row.id === c.id) ? {...c,saved:true} : c));
      forward();
    } catch {
      react('concern');
      setMessage('Clients could not be saved. Try again or continue setup.');
    } finally { setBusy(false); }
  }

  async function finish() {
    if (!chosen && designs.status !== 'error') return;
    setBusy(true);
    // A background belongs to the design it was made for.
    const kept = chosen !== null && chosen.name === existing?.design?.name ? profile.background : '';
    const result = await save({...profile, design: chosen, background: kept});
    setBusy(false);
    // The flow ends on the celebration; a device-only save is reported as a toast that outlives it.
    if (result === 'device-only' && user) toast('Saved on this device. Reopen your business profile and save it again when connected.', 'info');
    sound('celebrate');
    go('done', 1);
  }

  const footer = (() => {
    switch (step) {
      case 'use': return <button type="button" className="button primary ob-continue" disabled={!use} onClick={forward}>Continue</button>;
      case 'clients': return <button type="submit" form={FORM_ID} className="button primary ob-continue" disabled={busy}>{busy ? 'Saving…' : user && pending.length ? 'Save clients' : user && clients.some(c => c.saved) ? 'Continue' : 'Choose later'}</button>;
      case 'design': return designs.status === 'error'
        ? <button type="button" className="button primary ob-continue" disabled={busy} onClick={() => void finish()}>Finish setup</button>
        : <button type="button" className="button primary ob-continue" disabled={!chosen || busy || designs.status !== 'ready'} onClick={() => void finish()}>Use this design</button>;
      case 'done': return <button type="button" className="button primary ob-continue" onClick={() => { sound('advance'); onDone(); }}>Start invoicing</button>;
      default: return <button type="submit" form={FORM_ID} className="button primary ob-continue">Continue</button>;
    }
  })();
  const mood = reaction?.step === step ? reaction.mood : step === 'design' && designs.status === 'ready' ? 'tease' : ARRIVAL[step];

  return <section className="onboarding" data-step={step} aria-labelledby="onboarding-title">
    <div className="ob-bar">
      <button type="button" className="icon-button settings-back" disabled={busy} aria-label={index > 0 && step !== 'done' ? 'Back' : 'Close'} onClick={back}><Icon as={index > 0 && step !== 'done' ? ChevronLeft : X} size={23}/></button>
      <SetupProgress step={Math.min(index + 1, flow.length - 1)} count={flow.length - 1}/>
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
      {step === 'clients' && <ClientsStep signedIn={!!user} rows={clients} onNext={() => void saveClients()} onSkip={forward} busy={busy} setRows={update => setClients(rows => update(rows).slice(0, MAX_CLIENT_ROWS))} message={message}/>}
      {step === 'design' && <DesignStep profile={profile} logoUrl={logoUrl} designs={designs} chosen={chosen}
        onChoose={d => { sound('tap'); react('nod'); setChosen(d); }} onMore={() => { sound('tap'); setAi(false); setStyle(s => s + 1); }}
        onAi={user && offersAi && !ai ? () => { sound('tap'); setAi(true); setStyle(s => s + 1); } : undefined} onRetry={() => { setAi(false); setStyle(s => s + STYLES.length); }}/>}
      {step === 'done' && <DoneStep profile={profile} design={chosen} logoUrl={logoUrl}/>}
    </div>
    <div className="ob-footer">
      <StepGuide step={step} index={index} count={flow.length - 1} needsChoice={step === 'use' && !use} clientsSaved={clients.some(c=>!!c.saved) && pending.length === 0}
        fallback={step === 'design' && designs.status === 'error'}/>
      {footer}
    </div>
  </section>;
}
