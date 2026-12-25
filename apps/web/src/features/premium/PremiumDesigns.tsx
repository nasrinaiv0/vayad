import {useState} from 'react';
import {Dialog} from '../../components/ui/Dialog';
import {Bone} from '../../components/ui/Skeletons';
import {useDesignPreview, useDesignCollection} from '../design/collection';
import {PremiumInvoice} from '../design/PremiumInvoice';
import type {TemplateSpec} from '../design/spec';

/** Every premium design in full colour, with empty invoice lines. Pressing one shows it larger. */
export function PremiumDesigns() {
  const [selected, setSelected] = useState<TemplateSpec | null>(null);
  const preview = useDesignPreview();
  const collection = useDesignCollection();
  return <section aria-labelledby="premium-gallery-title">
    <div className="premium-gallery-head">
      <h2 id="premium-gallery-title">Premium invoice designs</h2>
      {collection.status === 'ready' && <span>{collection.designs.length} designs</span>}
    </div>
    {collection.status === 'unavailable'
      ? <p className="muted-note">Design previews are unavailable right now. You can still browse designs in Templates.</p>
      : <ul className="premium-gallery-row" aria-label="Invoice designs" aria-busy={collection.status === 'loading'}>
        {collection.status === 'loading'
          ? [0, 1, 2, 3].map(i => <li key={i} aria-hidden="true"><Bone w="100%" h={180} r={10}/></li>)
          : collection.designs.map(design => <li key={design.name}>
            <PremiumInvoice design={design} content={preview} label={`${design.name} invoice design preview`}/>
            <button className="preview-layout" type="button" aria-label={'Enlarge ' + design.name} onClick={() => setSelected(design)}>{design.name}</button>
          </li>)}
      </ul>}
    <p className="fine-print">Amounts appear when you add items.</p>
    {selected && <Dialog open onClose={() => setSelected(null)} title={selected.name} size="lg">
      <PremiumInvoice design={selected} content={preview} label={selected.name + ' invoice design preview'}/>
    </Dialog>}
  </section>;
}
