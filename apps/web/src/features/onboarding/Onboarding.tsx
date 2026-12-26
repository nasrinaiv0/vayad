import {useEffect, useState} from 'react';
import type {User} from '@supabase/supabase-js';
import {BackButton} from '../../components/ui/PageBar';
import {useToast} from '../../components/ui/Toast';
import {usePlanRequest} from '../../lib/planRequest';
import {draftLogoBlob, prepareDraftLogo, useDraftLogoUrl} from '../../lib/draftLogo';
import {emptyProfile, useProfile, type BusinessProfile, type UseType} from '../../lib/profile';
import {useSound} from '../../lib/sound';
import {useWorkspaceData} from '../../lib/workspace';
import {fitsWithLogo, useBackgroundUrl} from '../design/background';
import {isDesignSet, logoColours, type DesignBrief, type TemplateSpec} from '../design/spec';
import {ProfileFailed} from '../settings/ProfileFailed';
import {StepGuide, type Step} from './StepGuide';
import {SetupProgress} from '../account/SignInCelebration';
import {DesignStep, DoneStep, offered, type Designs} from './DesignStep';
import {MascotHero, type Mood} from './MascotHero';
import {useAnswers} from './useAnswers';
import {useSetupStep} from './useSetupStep';
import {ContactStep, FORM_ID, IdentityStep, PaymentStep, UseStep} from './steps';
import './onboarding.css';
import {PanelSkeleton} from '../../components/ui/Skeletons';

export {previewContent} from './preview';

/** One screen per step, with an accessible scroll area on smaller screens. */
const FLOW: readonly Step[] = ['use', 'identity', 'contact', 'payment', 'design', 'done'];
const STYLES: ReadonlyArray<DesignBrief['style']> = ['classic', 'modern', 'bold', 'minimal'];
/** What Aries does on arrival at each step (approved rig motions only). */
const ARRIVAL: Record<Step, Mood> = {use: 'welcome', identity: 'think', contact: 'nod', payment: 'invoice', design: 'think', done: 'paid'};

/** The address they signed in with, unless Apple made it up to hide theirs. */
const signInEmail = (user: User | null) => user?.email && !user.email.endsWith('@privaterelay.appleid.com') ? user.email : '';

interface FlowProps { user: User | null; onDone: () => void; onStart: () => void }

/** Waits for the saved profile so a reload never starts blank and overwrites it. */
export function Onboarding(props: FlowProps) {
  const {state} = useProfile();
  if (state.status === 'loading') return <section className="onboarding" aria-label="Loading your details"><div className="ob-stage"><PanelSkeleton label="Loading your details" rows={4}/></div></section>;
  if (state.status === 'failed') return <section className="onboarding" aria-label="Your details">
    <div className="ob-bar"><BackButton label="Back" onClick={props.onDone}/></div>
    <div className="ob-stage"><ProfileFailed/></div>
  </section>;
  return <OnboardingFlow {...props} existing={state.profile}/>;
}

function OnboardingFlow({user, onDone, onStart, existing}: FlowProps & {existing: BusinessProfile | null}) {
  const request = usePlanRequest();
  const {save} = useProfile();
  const toast = useToast();
  const sound = useSound();
  const {saved, use, setUse, profile, setProfile, forget} = useAnswers(existing, signInEmail(user));
  const {step, index, direction, forward: next, back: previous, leave} = useSetupStep({steps: FLOW, first: saved ? 'identity' : 'use',
    allowed: wanted => wanted === 'use' || (use !== null && (wanted === 'identity' || profile.name.trim() !== ''))});
  const [designs, setDesigns] = useState<Designs>({status: 'idle'});
  const [style, setStyle] = useState(0);
  // Built-in designs by default. AI runs only for the request the person asked for.
  const [ai, setAi] = useState(false);
  const {capabilities} = useWorkspaceData();
  const offersAi = capabilities?.ai_designs_configured === true;
  const [own] = useState(existing?.design ?? null);
  const [chosen, setChosen] = useState<TemplateSpec | null>(own);
  const background = useBackgroundUrl(own ? profile.background : '');
  const [reaction, setReaction] = useState<{step: Step; mood: Mood; n: number} | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof BusinessProfile>(key: K, value: BusinessProfile[K]) => setProfile(p => ({...p, [key]: value}));
  // The production CSP allows blob: images only, so the stored PNG is shown through an object URL.
  const logoUrl = useDraftLogoUrl(profile.logo);

  useEffect(() => {
    if (step !== 'design') return undefined;
    const controller = new AbortController();
    setDesigns({status: 'loading'});
    sound('loading');
    const brief: DesignBrief = {use: profile.use, category: profile.category, style: STYLES[style % STYLES.length] ?? 'classic', palette_hint: profile.brandColours, count: 3, description: '', use_ai: ai};
    request('/api/v1/designs/generate',isDesignSet,controller.signal,brief)
      .then(result => { setDesigns({status: 'ready', set: result}); const list = offered(own, result.designs); setChosen(current => list.find(d => d.name === current?.name) ?? list[0] ?? null); sound('pop'); })
      .catch((error: unknown) => { if (!controller.signal.aborted) setDesigns({status: 'error', message: error instanceof Error ? error.message : 'Designs are unavailable'}); });
    return () => controller.abort();
  }, [step, style, ai, profile.use, profile.category, profile.brandColours, own, sound, request]);

  const forward = () => { sound('advance'); setMessage(''); next(); };
  const back = () => { sound('back'); setMessage(''); previous(onDone); };
  const skip = () => { forget(); leave(onDone); };
  const react = (mood: Mood) => setReaction(r => ({step, mood, n: (r?.n ?? 0) + 1}));

  function choose(value: UseType) {
    sound('select');
    react('nod');
    setUse(value);
    setProfile(p => ({...emptyProfile(value), ...(p.use === value ? p : {email: p.email}), use: value,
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

  async function finish() {
    if (!chosen && designs.status !== 'error') return;
    setBusy(true);
    // A background belongs to the design it was made for.
    const picture = chosen !== null && chosen === own ? profile.background : '';
    const result = await save({...profile, design: chosen, background: picture});
    forget();
    setBusy(false);
    // The flow ends on the celebration; a device-only save is reported as a toast that outlives it.
    if (result === 'device-only' && user) toast('Saved on this device. Reopen your business profile and save it again when connected.', 'info');
    sound('celebrate');
    next();
  }

  const footer = (() => {
    switch (step) {
      case 'use': return <button type="button" className="button primary ob-continue" disabled={!use} onClick={forward}>Continue</button>;
      case 'design': return designs.status === 'error'
        ? <button type="button" className="button primary ob-continue" disabled={busy} onClick={() => void finish()}>Finish setup</button>
        : <button type="button" className="button primary ob-continue" disabled={!chosen || busy || designs.status !== 'ready'} onClick={() => void finish()}>Use this design</button>;
      case 'done': return <button type="button" className="button primary ob-continue" onClick={() => { sound('advance'); leave(saved ? onDone : onStart); }}>{saved ? 'Done' : 'Start invoicing'}</button>;
      default: return <button type="submit" form={FORM_ID} className="button primary ob-continue">Continue</button>;
    }
  })();
  const mood = reaction?.step === step ? reaction.mood : step === 'design' && designs.status === 'ready' ? 'tease' : ARRIVAL[step];

  return <section className="onboarding" data-step={step} aria-labelledby="onboarding-title">
    <div className="ob-bar">
      <BackButton disabled={busy} label="Back" onClick={back}/>
      <SetupProgress step={Math.min(index + 1, FLOW.length - 1)} count={FLOW.length - 1}/>
      {step === 'use' && <button type="button" className="ob-skip" onClick={skip}>Skip for now</button>}
    </div>
    <MascotHero mood={mood} replay={reaction?.n ?? 0} celebrate={step === 'done'}/>
    <div className="ob-stage" key={step} data-direction={direction > 0 ? 'forward' : 'back'}>
      {step === 'use' && <UseStep use={use} onChoose={choose}/>}
      {step === 'identity' && <IdentityStep profile={profile} set={set} logoUrl={logoUrl} message={message} onLogo={file => void addLogo(file)}
        onRemoveLogo={() => setProfile(p => ({...p, logo: '', brandColours: []}))} onNext={forward}/>}
      {step === 'contact' && <ContactStep profile={profile} set={set} onNext={forward}/>}
      {step === 'payment' && <PaymentStep profile={profile} set={set} onNext={forward}/>}
      {step === 'design' && <DesignStep profile={profile} logoUrl={logoUrl} designs={designs} own={own} background={background} chosen={chosen}
        onChoose={d => { sound('tap'); react('nod'); setChosen(d); }} onMore={() => { sound('tap'); setAi(false); setStyle(s => s + 1); }}
        onAi={user && offersAi && !ai ? () => { sound('tap'); setAi(true); setStyle(s => s + 1); } : undefined} onRetry={() => { setAi(false); setStyle(s => s + STYLES.length); }}/>}
      {step === 'done' && <DoneStep profile={profile} design={chosen} background={chosen === own ? background : null} logoUrl={logoUrl}/>}
    </div>
    <div className="ob-footer">
      <StepGuide step={step === 'done' && saved ? 'saved' : step} index={index} count={FLOW.length - 1} needsChoice={step === 'use' && !use}
        fallback={step === 'design' && designs.status === 'error'}/>
      {footer}
    </div>
  </section>;
}
