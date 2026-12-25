import {useState} from 'react';
import {Crown, ImagePlus, RefreshCw, Trash2} from 'lucide-react';
import {Glide} from '../../components/ui/Glide';
import {Icon} from '../../components/ui/primitives';
import {usePremiumDesigns} from '../../lib/entitlement';
import {useBackgroundUrl} from '../design/background';
import {useDesignPreview} from '../design/collection';
import {PremiumInvoice} from '../design/PremiumInvoice';
import {useApplyDesign} from '../design/useApplyDesign';
import {MONTHLY_BACKGROUNDS} from './designRequests';
import type {Message} from './model';
import type {Aries} from './useAries';

type Applying = {status: 'idle'} | {status: 'saving'} | {status: 'done' | 'refused'; message: string};

/** Three templates made from a description: look at one, add a background, make it the invoice design. */
export function DesignReply({message, aries, backgrounds, onChoose, onUnlock, onSetup}: {
  message: Extract<Message, {kind: 'designs'}>; aries: Aries; backgrounds: boolean;
  onChoose: (index: number) => void; onUnlock: () => void; onSetup: () => void;
}) {
  const {id, set, index, look} = message;
  const premium = usePremiumDesigns();
  const preview = useDesignPreview();
  const apply = useApplyDesign();
  const [applying, setApplying] = useState<Applying>({status: 'idle'});
  const background = aries.picture(id, index);
  const image = background.status === 'ready' ? background.image : '';
  const url = useBackgroundUrl(image);
  const design = set.designs[index];
  if (!design) return null;
  const painting = background.status === 'loading';

  async function use() {
    if (!design || applying.status === 'saving') return;
    setApplying({status: 'saving'});
    try {
      const result = await apply(design, image);
      if (result.status === 'needs-setup') { setApplying({status: 'idle'}); onSetup(); }
      else setApplying({status: result.status === 'applied' ? 'done' : 'refused', message: result.message});
    } catch { setApplying({status: 'refused', message: 'The design couldn’t be saved. Try again.'}); }
  }
  const choose = (next: number) => { setApplying({status: 'idle'}); onChoose(next); };

  return <div className="design-reply">
    <p>{set.source === 'built_in' ? set.note + '.' : 'Here are three designs. Tell me what to change, or use one.'}</p>
    <div className="design-page" key={index} data-loading={painting} aria-busy={painting}>
      <PremiumInvoice design={design} content={preview} background={url} label={`${design.name} invoice design preview`}/>
    </div>
    <div className="design-options" role="group" aria-label="Designs">
      {set.designs.map((option, i) => <button type="button" key={i} aria-pressed={i === index} onClick={() => choose(i)}>
        <span className="design-swatch" aria-hidden="true"><i style={{background: option.palette.primary}}/><i style={{background: option.palette.metal}}/><i style={{background: option.palette.paper}}/></span>
        {option.name}</button>)}
      <Glide to="chosen"/>
    </div>
    <div className="chat-actions">
      {premium
        ? <button type="button" className="button primary" disabled={painting || applying.status === 'saving'} onClick={() => void use()}>{applying.status === 'saving' ? 'Saving…' : 'Use for my invoices'}</button>
        : <button type="button" className="button primary" onClick={onUnlock}><Icon as={Crown} size={17}/>Unlock with Premium</button>}
      {premium && backgrounds && <button type="button" className="button secondary" disabled={painting} onClick={() => { setApplying({status: 'idle'}); void aries.paint(id, index, design, look); }}>
        <Icon as={image ? RefreshCw : ImagePlus} size={18}/>{painting ? 'Painting background…' : image ? 'Try another background' : 'Add a background'}</button>}
      {image && <button type="button" className="icon-button" aria-label="Remove background" onClick={() => { setApplying({status: 'idle'}); aries.erase(id, index); }}><Icon as={Trash2} size={18}/></button>}
    </div>
    {background.status === 'error' && <p role="alert" className="field-error">{background.message}</p>}
    {applying.status === 'refused' && <p role="alert" className="field-error">{applying.message}</p>}
    <p role="status" className={applying.status === 'done' ? 'chat-done' : 'visually-hidden'}>{applying.status === 'done' ? applying.message + '.' : background.status === 'ready' ? 'Background added' : ''}</p>
    {premium && backgrounds && <p className="fine-print">{aries.remaining === null
      ? `You can make ${MONTHLY_BACKGROUNDS} AI backgrounds a month. Each try that makes one counts.`
      : `${aries.remaining} of ${MONTHLY_BACKGROUNDS} AI backgrounds left this month.`}</p>}
  </div>;
}
