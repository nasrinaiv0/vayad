import {emptyProfile, useProfile} from '../../lib/profile';
import {navigate} from '../../lib/router';
import {previewContent} from '../onboarding/preview';
import {lazy, Suspense, useState, type ReactNode} from 'react';
import {ChevronLeft, Crown} from 'lucide-react';
import {Dialog} from '../../components/ui/Dialog';
import {Badge, ErrorState, Icon, PageHeader} from '../../components/ui/primitives';
import {DesignsSkeleton} from '../../components/ui/Skeletons';
import {useToast} from '../../components/ui/Toast';
import {AriesGlyph} from '../../components/ui/AriesBotIcon';
import {usePremiumDesigns} from '../../lib/entitlement';
import {useWorkspaceData} from '../../lib/workspace';
import {fitsWithLogo} from '../design/background';
import {useDesignPreview, useDesignCollection} from '../design/collection';
import {PremiumInvoice, type PremiumContent} from '../design/PremiumInvoice';
import type {TemplateSpec} from '../design/spec';
import {InvoicePaper} from '../invoices/InvoicePaper';
import './designGallery.css';
import './templateDesigner.css';

const TemplateDesigner = lazy(() => import('./TemplateDesigner').then(m => ({default: m.TemplateDesigner})));

type Selected = {kind: 'standard'} | {kind: 'premium'; design: TemplateSpec};

function PremiumSeal() {
  return <span className="premium-seal" aria-hidden="true"><Icon as={Crown} size={19}/></span>;
}

/** The standard preview is empty until the account supplies invoice content. */
function StandardPreview({preview}: {preview:PremiumContent}) {
  return <InvoicePaper number="" status="Preview" seller={preview.seller.name} client={preview.client} currency=""
    issueDate={null} dueDate={null} draft={false} subtotal={null} discount={null} tax={null} total={null}
    lines={[{description:'Your items', detail:'', amount:''}]}/>;
}

/**
 * Templates: the standard invoice (free) and every premium design. Premium designs are always
 * visible; only a plan that includes them (reported by the Vayad service) can apply one.
 */
export function DesignGallery({onNewInvoice, onUnlock, onSetup, request, setRequest}: {
  onNewInvoice: () => void; onUnlock: () => void; onSetup: () => void;
  /** The description to design from, or null while the designer is closed. */
  request: string | null; setRequest: (description: string | null) => void;
}) {
  const premium = usePremiumDesigns();
  const preview = useDesignPreview();
  const {state: profile, save} = useProfile();
  const {capabilities} = useWorkspaceData();
  const designer = capabilities?.ai_designs_configured === true;
  const toast = useToast();

  async function apply(design: TemplateSpec, background = '') {
    if (!premium) return;
    if (profile.status !== 'ready' || !profile.profile) { onSetup(); return; }
    if (!fitsWithLogo(background, profile.profile.logo)) {
      toast('Your logo is too detailed to use with a background. Remove the background or choose a simpler logo.', 'info');
      return;
    }
    const result = await save({...profile.profile, design, background});
    setRequest(null);
    toast(result === 'saved' ? `${design.name} is now your invoice design` : `${design.name} saved on this device`, 'success');
  }

  return <>
    <Gallery preview={preview} onNewInvoice={onNewInvoice} onUnlock={onUnlock} apply={premium ? apply : null} lead={designer &&
      <div className="designs-create">
        <span className="designs-create-mark" aria-hidden="true"><AriesGlyph size={22}/></span>
        <p><strong>Design your own</strong> <span>Describe a look. Aries draws the template{capabilities.ai_backgrounds_configured ? ' and its background' : ''}.</span></p>
        <button type="button" className={'button ' + (premium ? 'primary' : 'secondary')} onClick={() => setRequest('')}>Design</button>
      </div>}/>
    {designer && request !== null && profile.status === 'ready' && <Suspense fallback={null}>
      <TemplateDesigner initial={request} profile={profile.profile} preview={preview} premium={premium} backgrounds={capabilities.ai_backgrounds_configured === true}
        onClose={() => setRequest(null)} onApply={apply} onUnlock={() => { setRequest(null); onUnlock(); }}/>
    </Suspense>}
  </>;
}

/** Previewing designs never mounts the editor or reads saved business details. */
export function PublicTemplates() {
  const signIn = () => navigate({view:'signin'});
  const preview = previewContent({...emptyProfile('personal'),name:'Your business'}, null);
  return <main className="content full-screen">
    <div className="view public-designs">
      <div className="public-designs-actions">
        <button type="button" className="public-designs-back" aria-label="Back to Vayad"
          onClick={() => navigate({view:'start'}, {replace:true})}><Icon as={ChevronLeft} size={24}/>Vayad</button>
        <button type="button" className="button secondary small" onClick={signIn}>Sign in</button>
      </div>
      <Gallery preview={preview} onNewInvoice={signIn} onUnlock={signIn} apply={null} previewOnly/>
    </div>
  </main>;
}

function Gallery({preview,onNewInvoice,onUnlock,apply,previewOnly = false,lead}: {
  preview:PremiumContent; onNewInvoice:()=>void; onUnlock:()=>void;
  apply:((design:TemplateSpec)=>Promise<void>) | null; previewOnly?:boolean; lead?:ReactNode;
}) {
  const [attempt, setAttempt] = useState(0);
  const collection = useDesignCollection(attempt);
  const [selected, setSelected] = useState<Selected | null>(null);
  const count = collection.status === 'ready' ? collection.designs.length : 0;
  const premium = apply !== null;

  return <section className="designs" aria-labelledby="designs-title">
    <PageHeader title="Templates" subtitle={previewOnly ? 'Preview any design. Sign in to create an invoice.' : count ? `Standard and ${count} premium designs` : 'Invoice designs'}/>
    <h2 id="designs-title" className="visually-hidden">Invoice designs</h2>
    {lead}
    {!previewOnly && !premium && <div className="designs-plan">
      <PremiumSeal/>
      <p><strong>Every design, with Premium.</strong> <span>Standard is free.</span></p>
      <button type="button" className="button primary small" onClick={onUnlock}>See plans</button>
    </div>}

    <ul className="designs-grid" aria-label="Invoice designs">
        <li>
          <button type="button" className="design-tile" onClick={() => setSelected({kind: 'standard'})}>
            <span className="design-frame is-standard" aria-hidden="true"><StandardPreview preview={preview}/></span>
            <span className="design-meta"><strong>Standard</strong><Badge tone="positive">Included</Badge></span>
          </button>
        </li>
        {collection.status === 'ready' && collection.designs.map(design => <li key={design.name}>
            <button type="button" className="design-tile" data-locked={!premium} onClick={() => setSelected({kind: 'premium', design})}>
              <span className="design-frame" aria-hidden="true">
                <PremiumInvoice design={design} content={preview}/>
                <PremiumSeal/>
              </span>
              <span className="design-meta"><strong>{design.name}</strong><span className="premium-chip">Premium{!premium && <span className="visually-hidden">, locked</span>}</span></span>
            </button>
          </li>)}
    </ul>
    {collection.status === 'loading' && <DesignsSkeleton/>}
    {collection.status === 'unavailable' &&
      (previewOnly ? <div className="designs-retry">
        <p role="status">Premium previews are unavailable.</p>
        <button type="button" className="button secondary" onClick={() => setAttempt(n => n + 1)}>Try again</button>
      </div> : <ErrorState message="Designs couldn’t load. Check your connection and try again." onRetry={() => setAttempt(n => n + 1)}/>)}
    {!previewOnly && <p className="fine-print designs-note">Amounts appear when you add items. Your invoices use your own details.</p>}

    {selected && <Dialog open onClose={() => setSelected(null)} size="lg"
      title={selected.kind === 'standard' ? 'Standard' : selected.design.name}
      description={selected.kind === 'standard' ? 'Included with every account' : premium ? 'Included in your plan' : 'Premium design · unlocks with a plan'}
      footer={selected.kind === 'standard'
        ? <button type="button" className="button primary block" onClick={() => { setSelected(null); onNewInvoice(); }}>{previewOnly ? 'Sign in to use Standard' : 'Create an invoice'}</button>
        : premium
          ? <button type="button" className="button primary block" onClick={async () => { await apply(selected.design); setSelected(null); }}>Use for my invoices</button>
          : <button type="button" className="button primary block" onClick={() => { setSelected(null); onUnlock(); }}><Icon as={Crown} size={17}/>{previewOnly ? 'Sign in to see plans' : 'Unlock with Premium'}</button>}>
      <div className="design-large" data-locked={selected.kind === 'premium' && !premium}>
        {selected.kind === 'standard' ? <StandardPreview preview={preview}/>
          : <PremiumInvoice design={selected.design} content={preview} label={`${selected.design.name} invoice design preview`}/>}
      </div>
    </Dialog>}
  </section>;
}
