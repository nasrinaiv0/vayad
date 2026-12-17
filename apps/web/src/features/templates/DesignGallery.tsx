import {useWorkspaceData} from '../../lib/workspace';
import {useState} from 'react';
import {LockKeyhole, Sparkles} from 'lucide-react';
import {Dialog} from '../../components/ui/Dialog';
import {Badge, ErrorState, Icon, PageHeader} from '../../components/ui/primitives';
import {DesignsSkeleton} from '../../components/ui/Skeletons';
import {useToast} from '../../components/ui/Toast';
import {usePremiumDesigns} from '../../lib/entitlement';
import {useProfile} from '../../lib/profile';
import {useDesignPreview, useDesignCollection} from '../design/collection';
import {PremiumInvoice} from '../design/PremiumInvoice';
import type {TemplateSpec} from '../design/spec';
import {InvoicePaper} from '../invoices/InvoicePaper';
import {useLiquidGlass} from '../../components/ui/LiquidGlass';
import './designGallery.css';

type Selected = {kind: 'standard'} | {kind: 'premium'; design: TemplateSpec};

/** The lock on a locked design: a small rimless lens over the invoice art it sits on. */
function LockLens() {
  const [ref, defs] = useLiquidGlass(15);
  return <>{defs}<span className="design-lock" ref={ref}><Icon as={LockKeyhole} size={15}/></span></>;
}

/** The standard preview is empty until the account supplies invoice content. */
function StandardPreview() {
  const preview = useDesignPreview();
  return <InvoicePaper number="" status="Preview" seller={preview.seller.name} client={preview.client} currency=""
    issueDate={null} dueDate={null} draft={false} subtotal={null} discount={null} tax={null} total={null}
    lines={[{description:'Your items', detail:'', amount:''}]}/>;
}

/**
 * Templates: the standard invoice (free) and every premium design. Premium designs are always
 * visible; only a plan that includes them (reported by the Vayad service) can apply one.
 */
export function DesignGallery({onNewInvoice, onUnlock, onSetup}: {onNewInvoice: () => void; onUnlock: () => void; onSetup: () => void}) {
  const premium = usePremiumDesigns();
  const {local} = useWorkspaceData();
  const [attempt, setAttempt] = useState(0);
  const preview = useDesignPreview();
  const collection = useDesignCollection(attempt);
  const [selected, setSelected] = useState<Selected | null>(null);
  const {state: profile, save} = useProfile();
  const toast = useToast();
  const count = collection.status === 'ready' ? collection.designs.length : 0;

  async function apply(design: TemplateSpec) {
    // A design belongs to the business profile; without one, set the profile up first.
    if (profile.status !== 'ready' || !profile.profile) { setSelected(null); onSetup(); return; }
    const result = await save({...profile.profile, design});
    toast(result === 'saved' ? `${design.name} is now your invoice design` : `${design.name} saved on this device`, 'success');
    setSelected(null);
  }

  return <section className="designs" aria-labelledby="designs-title">
    <PageHeader title="Templates" subtitle={local ? 'Use Standard for a local draft.' : count ? `Standard and ${count} premium designs` : 'Invoice designs'}/>
    <h2 id="designs-title" className="visually-hidden">Invoice designs</h2>
    {!local && !premium && <div className="designs-plan">
      <span className="designs-plan-icon"><Icon as={Sparkles} size={18}/></span>
      <p><strong>Every design, with Premium.</strong> <span>Free accounts use the standard invoice.</span></p>
      <button type="button" className="button primary small" onClick={onUnlock}>See plans</button>
    </div>}

    <ul className="designs-grid" aria-label="Invoice designs">
        <li>
          <button type="button" className="design-tile" onClick={() => setSelected({kind: 'standard'})}>
            <span className="design-frame is-standard" aria-hidden="true"><StandardPreview/></span>
            <span className="design-meta"><strong>Standard</strong><Badge tone="positive">Included</Badge></span>
          </button>
        </li>
        {collection.status === 'ready' && collection.designs.map(design => <li key={design.name}>
            <button type="button" className="design-tile" onClick={() => setSelected({kind: 'premium', design})}>
              <span className="design-frame" aria-hidden="true">
                <PremiumInvoice design={design} content={preview}/>
                {!premium && <LockLens/>}
              </span>
              <span className="design-meta"><strong>{design.name}</strong><span className="premium-chip">Premium{!premium && <span className="visually-hidden">, locked</span>}</span></span>
            </button>
          </li>)}
    </ul>
    {collection.status === 'loading' && <DesignsSkeleton/>}
    {collection.status === 'unavailable' &&
      (local ? <div className="designs-retry">
        <p role="status">Premium previews are unavailable.</p>
        <button type="button" className="button secondary" onClick={() => setAttempt(n => n + 1)}>Try again</button>
      </div> : <ErrorState message="Designs couldn’t load. Check your connection and try again." onRetry={() => setAttempt(n => n + 1)}/>)}
    {!local && <p className="fine-print designs-note">Amounts appear when you add items. Your invoices use your own details.</p>}

    {selected && <Dialog open onClose={() => setSelected(null)} size="lg"
      title={selected.kind === 'standard' ? 'Standard' : selected.design.name}
      description={selected.kind === 'standard' ? (local ? 'Available in local mode' : 'Included with every account') : premium ? 'Included in your plan' : 'Premium design · unlocks with a plan'}
      footer={selected.kind === 'standard'
        ? <button type="button" className="button primary block" onClick={() => { setSelected(null); onNewInvoice(); }}>Create an invoice</button>
        : premium
          ? <button type="button" className="button primary block" onClick={() => void apply(selected.design)}>Use for my invoices</button>
          : <button type="button" className="button primary block" onClick={() => { setSelected(null); onUnlock(); }}><Icon as={LockKeyhole} size={17}/>Unlock with Premium</button>}>
      <div className="design-large">
        {selected.kind === 'standard' ? <StandardPreview/>
          : <PremiumInvoice design={selected.design} content={preview} label={`${selected.design.name} invoice design preview`}/>}
      </div>
    </Dialog>}
  </section>;
}
