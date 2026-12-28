import {useRef, useState} from 'react';
import {BackButton} from '../../components/ui/PageBar';
import {AriesGlyph} from '../../components/ui/AriesBotIcon';
import {ErrorState, PageHeader} from '../../components/ui/primitives';
import {useToast} from '../../components/ui/Toast';
import {usePremiumDesigns} from '../../lib/entitlement';
import {emptyProfile, useProfile, type BusinessProfile} from '../../lib/profile';
import {navigate} from '../../lib/router';
import {useWorkspaceData} from '../../lib/workspace';
import {useBackgroundUrl} from '../design/background';
import {useDesignPreview, useDesignCollection} from '../design/collection';
import type {PremiumContent} from '../design/PremiumInvoice';
import type {TemplateSpec} from '../design/spec';
import {useApplyDesign} from '../design/useApplyDesign';
import {previewContent} from '../onboarding/preview';
import {same} from './choices';
import {CustomiseDesign} from './customise/CustomiseDesign';
import {DesignGrid} from './DesignGrid';
import {CarouselSkeleton, DesignCarousel, type TemplateCarouselProps} from './TemplateCarousel';
import './designGallery.css';

interface GalleryProps {
  onNewInvoice: () => void; onUnlock: () => void; onSetup: () => void;
  /** Opens a design chat with Aries, or null where the service doesn't offer designs. */
  onDesign: (() => void) | null;
}

/**
 * Templates: the standard invoice (free) and every premium design. Premium designs are always
 * visible; only a plan that includes them (reported by the Vayad service) can apply one.
 */
export function DesignGallery({onNewInvoice, onUnlock, onSetup, onDesign}: GalleryProps) {
  const premium = usePremiumDesigns();
  const {state} = useProfile();
  if (state.status === 'loading') return <div className="designs"><PageHeader title="Templates" subtitle="Invoice designs"/><CarouselSkeleton/></div>;
  return <OwnGallery key={String(premium) + state.status} premium={premium} profile={premium && state.status === 'ready' ? state.profile : null}
    onNewInvoice={onNewInvoice} onUnlock={onUnlock} onSetup={onSetup} onDesign={onDesign}/>;
}

function OwnGallery({premium, profile, onNewInvoice, onUnlock, onSetup, onDesign}: GalleryProps & {premium: boolean; profile: BusinessProfile | null}) {
  const preview = useDesignPreview();
  const {capabilities} = useWorkspaceData();
  const applyDesign = useApplyDesign();
  const toast = useToast();
  const current = profile?.design ?? null;
  const background = useBackgroundUrl(profile?.background ?? '');
  // The design of this visit's start keeps its picture, so going back to it brings both back.
  const [first] = useState({design: current, background: profile?.background ?? ''});

  // The design being changed. Changes that weren't saved are kept while Templates is open.
  const [editing, setEditing] = useState<{base: TemplateSpec; draft: TemplateSpec | null; open: boolean} | null>(null);

  async function use(design: TemplateSpec | null, picture = design && same(design, first.design) ? first.background : '') {
    const result = await applyDesign(design, picture);
    if (result.status === 'needs-setup') onSetup();
    else toast(result.message, result.status === 'applied' ? 'success' : 'info');
  }
  /** Changing the design in use keeps the picture behind it. */
  const pictureOf = (base: TemplateSpec) => same(base, current) ? profile?.background ?? '' : '';
  function closeEditor(draft: TemplateSpec | null) {
    setEditing(editing && draft ? {...editing, draft, open: false} : null);
    if (draft) toast('Not saved yet. Open Customize to go on.');
  }

  return <>
    <Gallery content={preview} current={current} background={background} premium={premium} onUse={design => void use(design)} onUnlock={onUnlock} onStart={onNewInvoice}
      onCustomise={premium ? design => setEditing({base: design, draft: editing && same(editing.base, design) ? editing.draft : null, open: true}) : undefined}/>
    {editing?.open && <CustomiseDesign design={editing.base} draft={editing.draft} content={preview} background={same(editing.base, current) ? background : null}
      logoColours={profile?.brandColours ?? []} onClose={closeEditor} onSave={async design => { await use(design, pictureOf(editing.base)); setEditing(null); }}/>}
    {onDesign && <div className="designs-create">
      <span className="designs-create-mark" aria-hidden="true"><AriesGlyph size={22}/></span>
      <p><strong>Design your own</strong> <span>Describe a look. Aries draws the template{capabilities?.ai_backgrounds_configured ? ' and its background' : ''}.</span></p>
      <button type="button" className="button secondary" onClick={onDesign}>Design</button>
    </div>}
  </>;
}

/** Previewing designs never mounts the editor or reads saved business details. */
export function PublicTemplates() {
  const signIn = () => navigate({view: 'signin'});
  const preview = previewContent({...emptyProfile('personal'), name: 'Your business'}, null);
  return <main className="content full-screen">
    <div className="view public-designs">
      <div className="public-designs-actions">
        <BackButton label="Back to Vayad" onClick={() => navigate({view: 'start'}, {replace: true})}/>
        <button type="button" className="button secondary small" onClick={signIn}>Sign in</button>
      </div>
      <Gallery content={preview} current={null} premium={false} signedOut onUse={signIn} onUnlock={signIn}/>
    </div>
  </main>;
}

function Gallery({premium, signedOut = false, ...carousel}: TemplateCarouselProps & {content: PremiumContent; premium: boolean; signedOut?: boolean}) {
  const [attempt, setAttempt] = useState(0);
  const collection = useDesignCollection(attempt);
  const [all, setAll] = useState(false);
  // The grid opens the carousel on one design. A design that is put to use after that is where it goes next.
  const [opened, setOpened] = useState<{design: TemplateSpec | null; before: TemplateSpec | null} | null>(null);
  const start = opened && opened.before === carousel.current ? opened.design : carousel.current;
  const host = useRef<HTMLDivElement>(null);
  const designs = collection.status === 'ready' ? collection.designs : [];
  const subtitle = signedOut ? 'Preview any design. Sign in to use it in your workspace.' : !designs.length ? 'Invoice designs'
    : premium ? `Standard and ${designs.length} premium designs` : `Standard is free. Premium adds ${designs.length} more.`;

  function open(design: TemplateSpec | null) {
    setOpened({design, before: carousel.current});
    setAll(false);
    requestAnimationFrame(() => host.current?.querySelector<HTMLElement>('.carousel-track')?.focus());
  }

  return <div ref={host} className="designs">
    <PageHeader title="Templates" subtitle={subtitle}
      action={designs.length > 0 && <button type="button" className="button secondary small" onClick={() => setAll(!all)}>{all ? 'One by one' : 'See all'}</button>}/>
    {collection.status === 'loading' ? <CarouselSkeleton/>
      : all ? <DesignGrid designs={designs} current={carousel.current} content={carousel.content} background={carousel.background ?? null} premium={premium} signedOut={signedOut} onOpen={open}/>
      : <DesignCarousel {...carousel} premium={premium} designs={designs} start={start} signedOut={signedOut}/>}
    {collection.status === 'unavailable' && <ErrorState message="More designs couldn’t load. Check your connection and try again." onRetry={() => setAttempt(n => n + 1)}/>}
  </div>;
}
