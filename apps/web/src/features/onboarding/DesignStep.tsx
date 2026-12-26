import {usePremiumDesigns} from '../../lib/entitlement';
import {useEffect, useRef, useState, type KeyboardEvent} from 'react';
import {LockKeyhole, RefreshCw} from 'lucide-react';
import {AriesGlyph} from '../../components/ui/AriesBotIcon';
import {Icon} from '../../components/ui/primitives';
import type {BusinessProfile} from '../../lib/profile';
import {useWorkspaceData} from '../../lib/workspace';
import {AI_QUESTIONS, Consent} from '../chat/AriesParts';
import {useAiConsent} from '../chat/consent';
import {PremiumInvoice} from '../design/PremiumInvoice';
import type {DesignSet, TemplateSpec} from '../design/spec';
import {previewContent} from './preview';
import {StepHeading} from './steps';

export type Designs = {status: 'idle' | 'loading'} | {status: 'error'; message: string} | {status: 'ready'; set: DesignSet};
/** What the loading state says while designs are prepared (cycled, purely descriptive). */
const LOADING_LINES = ['Choosing a palette…', 'Drawing ornaments…', 'Setting the type…', 'Framing your logo…'] as const;
const LINE_MS = 900;

/** The design in use comes first, as it is: opening setup again must never swap it for another. */
export const offered = (own: TemplateSpec | null, designs: readonly TemplateSpec[]): readonly TemplateSpec[] =>
  own ? [own, ...designs.filter(d => d.name !== own.name)] : designs;

/** The chosen design's place in a gallery: by identity, else by name (a saved design reloaded). */
const selectedIndex = (list: readonly TemplateSpec[], chosen: TemplateSpec | null) =>
  chosen ? (list.includes(chosen) ? list.indexOf(chosen) : list.findIndex(d => d.name === chosen.name)) : -1;

export function DesignStep({profile, logoUrl, designs, own, background, chosen, onChoose, onMore, onAi, onRetry}: {
  profile: BusinessProfile; logoUrl: string | null; designs: Designs; own: TemplateSpec | null; background: string | null; chosen: TemplateSpec | null;
  onChoose: (design: TemplateSpec) => void; onMore: () => void; onAi?: (() => void) | undefined; onRetry: () => void;
}) {
  const gallery = useRef<HTMLDivElement>(null);
  // Premium designs are a preview unless the plan includes them (owner direction, 14 December).
  const premium = usePremiumDesigns();
  const list = designs.status === 'ready' ? offered(own, designs.set.designs) : [];
  const made = <>Made for your category{profile.brandColours.length ? ' and logo colours' : ''}.</>;
  return <>
    <div className="ob-heading-row">
      <StepHeading title={premium ? 'Your premium design' : 'Premium designs'} lead={premium
        ? <>{made} Change its colours and artwork any time in Templates.</>
        : <>{made} They unlock with Premium. Until then your invoices use the standard Vayad design; pick a favourite to keep for later.</>}/>
      <button type="button" className="button ghost ob-more" disabled={designs.status === 'loading'} onClick={onMore}><Icon as={RefreshCw} size={16}/>More styles</button>
    </div>
    {designs.status === 'loading' && <DesignsLoading/>}
    {designs.status === 'error' && <p role="alert" className="field-error">{designs.message} <button type="button" className="button ghost" onClick={onRetry}>Try again</button></p>}
    {designs.status === 'ready' && <>
      <div ref={gallery} className="design-gallery" role="radiogroup" aria-label="Invoice designs" onKeyDown={e => galleryKeys(e, list, chosen, onChoose, gallery.current)}>
        {list.map((d, i) => {
          const selected = selectedIndex(list, chosen);
          // A div, not a button: the preview is block content, which buttons may not contain.
          return <div role="radio" key={`${i}-${d.name}`} aria-checked={i === selected} tabIndex={i === Math.max(0, selected) ? 0 : -1} className="design-card"
            style={{animationDelay: `${i * 70}ms`}} onClick={() => onChoose(d)} onKeyDown={e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); onChoose(d); } }}>
            <PremiumInvoice design={d} content={previewContent(profile, logoUrl)} background={d === own ? background : null} label={`${d.name} design preview${premium ? '' : ', Premium'}`}/>
            <span className="design-meta-row"><span className="design-name">{d.name}</span>{!premium && <span className="design-premium"><Icon as={LockKeyhole} size={12}/>Premium</span>}</span></div>;
        })}
      </div>
      {onAi
        ? <CreateWithAi onAi={onAi}/>
        : <p className="design-source"><AriesGlyph size={16}/>{designs.set.note}</p>}
    </>}
  </>;
}

/** AI designs run only after the person allowed them. They are asked once for an account, here or in the chat. */
function CreateWithAi({onAi}: {onAi: () => void}) {
  const {owner} = useWorkspaceData();
  const [allowed, setAllowed] = useAiConsent(owner, 'designs');
  const [asking, setAsking] = useState(false);
  const part = useRef<HTMLDivElement>(null);
  /** The question takes the button's place and the other way round, so the focus goes along. */
  const show = (question: boolean) => {
    setAsking(question);
    requestAnimationFrame(() => part.current?.querySelector<HTMLElement>('[data-first]')?.focus());
  };
  return <div className="design-ai" ref={part}>
    {asking ? <section className="card panel-card" data-first tabIndex={-1} aria-label={AI_QUESTIONS.designs.title}>
      <h3>{AI_QUESTIONS.designs.title}</h3>
      <Consent use="designs" onAllow={() => { setAllowed(true); onAi(); }} onLater={() => show(false)}/>
    </section> : <>
      <button type="button" className="button ghost" data-first aria-describedby="design-ai-note" onClick={() => { if (allowed) onAi(); else show(true); }}><AriesGlyph size={16}/>Create with AI</button>
      <p id="design-ai-note" className="fine-print">Sends your category, style and logo colours to an AI provider.</p>
    </>}
  </div>;
}

// Radiogroup keyboard model: one tab stop, arrows move and select (WAI-ARIA radio group pattern).
function galleryKeys(event: KeyboardEvent<HTMLDivElement>, list: readonly TemplateSpec[], chosen: TemplateSpec | null, onChoose: (d: TemplateSpec) => void, host: HTMLDivElement | null) {
  const delta = {ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1}[event.key];
  if (delta === undefined && event.key !== 'Home' && event.key !== 'End') return;
  event.preventDefault();
  const current = Math.max(0, selectedIndex(list, chosen));
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? list.length - 1 : (current + (delta ?? 0) + list.length) % list.length;
  const design = list[next];
  if (!design) return;
  onChoose(design);
  host?.querySelectorAll<HTMLElement>('[role="radio"]')[next]?.focus();
}

function DesignsLoading() {
  const [line, setLine] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setLine(n => (n + 1) % LOADING_LINES.length), LINE_MS);
    return () => window.clearInterval(timer);
  }, []);
  return <div className="designs-loading" aria-busy="true">
    <div className="design-gallery">{[0, 1, 2].map(i => <div key={i} className="design-card paper-loading" style={{animationDelay: `${i * 120}ms`}}><span/></div>)}</div>
    <p role="status" className="loading-line">{LOADING_LINES[line]}</p>
  </div>;
}

export function DoneStep({profile, design, background, logoUrl}: {profile: BusinessProfile; design: TemplateSpec | null; background: string | null; logoUrl: string | null}) {
  return <div className="ob-done">
    {design && <div className="ob-done-paper" aria-hidden="true"><PremiumInvoice design={design} content={previewContent(profile, logoUrl)} background={background} label=""/></div>}
    <StepHeading title="You’re all set" lead={<>Your invoice profile is ready{profile.name ? <> for <strong>{profile.name}</strong></> : ''}. You can edit it any time in Settings.</>}/>
  </div>;
}
