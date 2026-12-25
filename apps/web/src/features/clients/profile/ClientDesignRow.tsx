import {useState} from 'react';
import {Check, ChevronRight} from 'lucide-react';
import {Dialog} from '../../../components/ui/Dialog';
import {ErrorState, Icon} from '../../../components/ui/primitives';
import {DesignsSkeleton} from '../../../components/ui/Skeletons';
import {useToast} from '../../../components/ui/Toast';
import {usePremiumDesigns} from '../../../lib/entitlement';
import {useProfile} from '../../../lib/profile';
import {useBackgroundUrl} from '../../design/background';
import {useBrandColours, useDesignCollection, useDesignPreview} from '../../design/collection';
import {PremiumInvoice, type PremiumContent} from '../../design/PremiumInvoice';
import {InvoicePaper} from '../../invoices/InvoicePaper';
import '../../templates/designGallery.css';
import {saveClientDesign, type ClientDesign} from './clientProfile';

const STANDARD: ClientDesign = {design: null, background: null};
const SAVE_MS = 15_000;
const nameOf = (choice: ClientDesign) => choice.design?.name ?? 'Standard';
const same = (a: ClientDesign, b: ClientDesign) => JSON.stringify([a.design, a.background ?? null]) === JSON.stringify([b.design, b.background ?? null]);

function Thumb({choice, content}: {choice: ClientDesign; content: PremiumContent}) {
  const background = useBackgroundUrl(choice.background ?? '');
  return <span className={'design-frame' + (choice.design ? '' : ' is-standard')} aria-hidden="true">{choice.design
    ? <PremiumInvoice design={choice.design} content={content} background={background}/>
    : <InvoicePaper number="" status="Preview" seller={content.seller.name} client={content.client} currency="" issueDate={null} dueDate={null} draft={false}
        subtotal={null} discount={null} tax={null} total={null} lines={[{description: 'Your items', detail: '', amount: ''}]}/>}</span>;
}

/** The design this client's invoices start with. Without one they follow the business design. */
export function ClientDesignRow({owner, client, design, onSaved}: {
  owner: string; client: {id: string; name: string}; design: ClientDesign | null; onSaved: () => void;
}) {
  const content = {...useDesignPreview(), client: client.name};
  const {state} = useProfile();
  const business = state.status === 'ready' ? state.profile : null;
  const usual: ClientDesign = business?.design ? {design: business.design, background: business.background || null} : STANDARD;
  const [choosing, setChoosing] = useState(false);
  return <>
    <button type="button" className="card client-design" aria-haspopup="dialog" onClick={() => setChoosing(true)}>
      <Thumb choice={design ?? usual} content={content}/>
      <span className="row-main"><small>Invoice design</small><strong>{nameOf(design ?? usual)}</strong>
        <small>{design ? 'Default for this client' : 'Follows your business design'}</small></span>
      <Icon as={ChevronRight} size={18}/>
    </button>
    {choosing && <DesignDialog owner={owner} client={client} content={content} current={design} usual={usual} onClose={() => setChoosing(false)}
      onSaved={() => { setChoosing(false); onSaved(); }}/>}
  </>;
}

function DesignDialog({owner, client, content, current, usual, onClose, onSaved}: {
  owner: string; client: {id: string; name: string}; content: PremiumContent; current: ClientDesign | null; usual: ClientDesign; onClose: () => void; onSaved: () => void;
}) {
  const premium = usePremiumDesigns();
  const [attempt, setAttempt] = useState(0);
  const collection = useDesignCollection(attempt, useBrandColours());
  const [saving, setSaving] = useState<string | null>(null);
  const toast = useToast();
  const listed = collection.status === 'ready' ? collection.designs.map((design): ClientDesign => ({design, background: null})) : [];
  // The current and business designs come first, even when they were made with AI and are in no collection.
  const choices = [...(current ? [current] : []), usual, STANDARD, ...listed]
    .filter(choice => premium || !choice.design)
    .filter((choice, index, all) => all.findIndex(other => same(other, choice)) === index);
  async function choose(choice: ClientDesign, key: string) {
    if (saving !== null) return;
    setSaving(key);
    try {
      await saveClientDesign(owner, client.id, choice, AbortSignal.timeout(SAVE_MS));
      toast(`${client.name} now uses ${nameOf(choice)}`, 'success');
      onSaved();
    } catch {
      toast('Could not change the design. Try again.', 'error');
      setSaving(null);
    }
  }
  return <Dialog open onClose={onClose} busy={saving !== null} size="lg" title="Invoice design" description={`New invoices for ${client.name} start with this design.`}>
    <ul className="designs-grid client-designs" aria-label="Designs" aria-busy={saving !== null}>{choices.map((choice, index) => {
      const chosen = current !== null && same(choice, current);
      const key = nameOf(choice) + index;
      return <li key={key}><button type="button" className="design-tile" aria-pressed={chosen} disabled={saving !== null} onClick={() => void choose(choice, key)}>
        <Thumb choice={choice} content={content}/>
        <span className="design-meta"><strong>{nameOf(choice)}</strong>{chosen ? <span className="design-chosen"><Icon as={Check} size={15}/>Default</span>
          : saving === key ? <span role="status">Saving…</span> : null}</span>
      </button></li>;
    })}</ul>
    {premium && collection.status === 'loading' && <DesignsSkeleton/>}
    {premium && collection.status === 'unavailable' && <ErrorState message="More designs couldn’t load." onRetry={() => setAttempt(n => n + 1)}/>}
  </Dialog>;
}
