import {useEffect, useRef, useState} from 'react';
import {LockKeyhole, Sparkles, WandSparkles} from 'lucide-react';
import {Dialog} from '../../components/ui/Dialog';
import {Badge, ErrorState, Icon, PageHeader} from '../../components/ui/primitives';
import {DesignsSkeleton} from '../../components/ui/Skeletons';
import {useToast} from '../../components/ui/Toast';
import {ApiError, isObject} from '../../lib/api';
import {usePremiumDesigns} from '../../lib/entitlement';
import {personalRequest} from '../../lib/personalRecords';
import {useProfile} from '../../lib/profile';
import {SAMPLE, useDesignCollection} from '../design/collection';
import {PremiumInvoice} from '../design/PremiumInvoice';
import {isTemplateSpec, type TemplateSpec} from '../design/spec';
import {InvoicePaper} from '../invoices/InvoicePaper';
import './designGallery.css';

type Selected = {kind: 'standard'} | {kind: 'premium'; design: TemplateSpec};
type Painting = {status: 'idle'} | {status: 'painting'} | {status: 'error'; message: string};
type Artwork = NonNullable<TemplateSpec['artwork']>;
const isArtworkReply = (v: unknown): v is Artwork => isObject(v) && isTemplateSpec({...SAMPLE_SPEC_SHAPE, artwork: v});
// A minimal valid spec used only to run the shared artwork check on a reply.
const SAMPLE_SPEC_SHAPE = {name: 'Check', layout: 'minimal', ornament: 'none', header: 'none', table: 'minimal', totals: 'boxed',
  footer: 'line', closing: 'business', typography: {display: 'nunito', labels: 'upper', tracking: 'normal'},
  palette: {ink: '#111111', paper: '#ffffff', primary: '#111111', secondary: '#333333', metal: '#b08d57', metal_light: '#e9d3a8'}};

const PAINT_FAILURE: Record<number, string> = {
  403: 'AI artwork is part of Premium.', 429: 'You’ve reached this hour’s limit. Try again later.',
  502: 'The artwork didn’t come out right. Try again.', 503: 'AI artwork isn’t available right now.',
};

/** The free design every account gets: the standard Vayad invoice, shown with the same sample business. */
function StandardPreview() {
  return <InvoicePaper number={SAMPLE.number} status="Sample" seller={SAMPLE.seller.name} client={SAMPLE.client} currency="PHP"
    issueDate="2026-12-08" dueDate="2027-01-07" draft={false} subtotal="88500.00" discount={null} tax={null} total="88500.00"
    lines={SAMPLE.lines.map(line => ({description: line.description, detail: `${line.quantity} × ${line.unitPrice}`, amount: line.amount.replace(/[^\d.]/g, '')}))}/>;
}

/**
 * Templates: the standard invoice (free) and every premium design. Premium designs are always
 * visible; only a plan that includes them (reported by the Vayad service) can apply one.
 */
export function DesignGallery({owner, onNewInvoice, onUnlock, onSetup}: {owner: string | null; onNewInvoice: () => void; onUnlock: () => void; onSetup: () => void}) {
  const premium = usePremiumDesigns();
  const [attempt, setAttempt] = useState(0);
  const collection = useDesignCollection(attempt);
  const [selected, setSelected] = useState<Selected | null>(null);
  const {state: profile, save} = useProfile();
  const toast = useToast();
  const [painting, setPainting] = useState<Painting>({status: 'idle'});
  const job = useRef<AbortController | null>(null);
  useEffect(() => () => job.current?.abort(), []);
  const category = profile.status === 'ready' && profile.profile ? profile.profile.category : 'other';

  function close() { job.current?.abort(); setPainting({status: 'idle'}); setSelected(null); }

  /** Ask the image service for stationery bands. Only the design and category are sent, never the logo or name. */
  async function paint(design: TemplateSpec) {
    if (!owner || job.current) return;
    const controller = new AbortController();
    job.current = controller;
    setPainting({status: 'painting'});
    try {
      const artwork = await personalRequest(owner, '/api/v1/designs/artwork', 'POST', isArtworkReply, controller.signal,
        {design: {...design, artwork: null}, category});
      if (controller.signal.aborted) return;
      setSelected({kind: 'premium', design: {...design, artwork}});
      setPainting({status: 'idle'});
    } catch (error) {
      if (controller.signal.aborted) return;
      setPainting({status: 'error', message: error instanceof ApiError ? PAINT_FAILURE[error.status] ?? 'AI artwork isn’t available right now.' : 'Check your connection and try again.'});
    } finally {
      if (job.current === controller) job.current = null;
    }
  }
  const count = collection.status === 'ready' ? collection.designs.length : 0;

  async function apply(design: TemplateSpec) {
    // A design belongs to the business profile; without one, set the profile up first.
    if (profile.status !== 'ready' || !profile.profile) { close(); onSetup(); return; }
    const result = await save({...profile.profile, design});
    toast(result === 'saved' ? `${design.name} is now your invoice design` : `${design.name} saved on this device`, 'success');
    close();
  }

  return <section className="designs" aria-labelledby="designs-title">
    <PageHeader title="Templates" subtitle={count ? `Standard and ${count} premium designs` : 'Invoice designs'}/>
    <h2 id="designs-title" className="visually-hidden">Invoice designs</h2>
    {!premium && <div className="designs-plan">
      <span className="designs-plan-icon"><Icon as={Sparkles} size={18}/></span>
      <p><strong>Every design, with Premium.</strong> <span>Free accounts use the standard invoice.</span></p>
      <button type="button" className="button primary small" onClick={onUnlock}>See plans</button>
    </div>}

    {collection.status === 'loading' ? <DesignsSkeleton/> : collection.status === 'unavailable'
      ? <ErrorState message="Designs couldn’t load. Check your connection and try again." onRetry={() => setAttempt(n => n + 1)}/>
      : <ul className="designs-grid" aria-label="Invoice designs">
        <li>
          <button type="button" className="design-tile" onClick={() => setSelected({kind: 'standard'})}>
            <span className="design-frame is-standard" aria-hidden="true"><StandardPreview/></span>
            <span className="design-meta"><strong>Standard</strong><Badge tone="positive">Included</Badge></span>
          </button>
        </li>
        {collection.designs.map(design => <li key={design.name}>
            <button type="button" className="design-tile" onClick={() => setSelected({kind: 'premium', design})}>
              <span className="design-frame" aria-hidden="true">
                <PremiumInvoice design={design} content={SAMPLE}/>
                {!premium && <span className="design-lock"><Icon as={LockKeyhole} size={15}/></span>}
              </span>
              <span className="design-meta"><strong>{design.name}</strong><span className="premium-chip">Premium{!premium && <span className="visually-hidden">, locked</span>}</span></span>
            </button>
          </li>)}
      </ul>}
    <p className="fine-print designs-note">Previews use a fictional business. Your invoices use your own details.</p>

    {selected && <Dialog open onClose={close} size="lg"
      title={selected.kind === 'standard' ? 'Standard' : selected.design.name}
      description={selected.kind === 'standard' ? 'Included with every account' : premium ? 'Included in your plan' : 'Premium design · unlocks with a plan'}
      footer={selected.kind === 'standard'
        ? <button type="button" className="button primary block" onClick={() => { close(); onNewInvoice(); }}>Create an invoice</button>
        : premium
          ? <div className="button-row stretch">
              {owner && <button type="button" className="button secondary" disabled={painting.status === 'painting'} onClick={() => void paint(selected.design)}>
                <Icon as={WandSparkles} size={17}/>{selected.design.artwork ? 'Paint again' : 'Paint with AI'}</button>}
              <button type="button" className="button primary" disabled={painting.status === 'painting'} onClick={() => void apply(selected.design)}>Use for my invoices</button>
            </div>
          : <button type="button" className="button primary block" onClick={() => { close(); onUnlock(); }}><Icon as={LockKeyhole} size={17}/>Unlock with Premium</button>}>
      {selected.kind === 'premium' && premium && <p className="design-ai-note" role="status">
        {painting.status === 'painting' ? 'Painting your stationery… this can take up to 30 seconds.'
          : painting.status === 'error' ? painting.message
          : selected.design.artwork ? 'AI artwork painted for this design. Your logo is placed by Vayad and never changed.'
          : 'Paint with AI creates artwork in this design’s colours. Your logo is never sent or changed.'}</p>}
      <div className={'design-large' + (painting.status === 'painting' ? ' is-painting' : '')} aria-busy={painting.status === 'painting'}>
        {selected.kind === 'standard' ? <StandardPreview/>
          : <PremiumInvoice design={selected.design} content={SAMPLE} label={`${selected.design.name} invoice design, sample`}/>}
      </div>
    </Dialog>}
  </section>;
}
