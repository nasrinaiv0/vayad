import {useState, type CSSProperties} from 'react';
import {Dialog} from '../../../components/ui/Dialog';
import {Chips, Segmented} from '../../../components/ui/primitives';
import {DISPLAY, PremiumInvoice, type PremiumContent} from '../../design/PremiumInvoice';
import type {TemplateSpec} from '../../design/spec';
import {same} from '../choices';
import {ColourSection} from './ColourSection';
import {CLOSINGS, CORNERS, ORNAMENTS, ownName, STRENGTHS, TYPEFACES, withStrength} from './looks';
import './customise.css';

type Section = 'colours' | 'text' | 'artwork';
const SECTIONS = [{value: 'colours', label: 'Colours'}, {value: 'text', label: 'Text'}, {value: 'artwork', label: 'Artwork'}] as const;

/**
 * Changes how a design looks, with the page beside the controls. Where things stand on the page never
 * changes. `draft` is what an earlier visit left unsaved.
 */
export function CustomiseDesign({design: base, draft, content, background, logoColours, onSave, onClose}: {
  design: TemplateSpec; draft: TemplateSpec | null; content: PremiumContent; background: string | null; logoColours: readonly string[];
  onSave: (design: TemplateSpec) => Promise<void>;
  /** The changes that were not saved, or null. */
  onClose: (unsaved: TemplateSpec | null) => void;
}) {
  const [design, setDesign] = useState(draft ?? base);
  const [section, setSection] = useState<Section>('colours');
  const [saving, setSaving] = useState(false);
  const changed = !same(design, base);
  const change = (part: Partial<TemplateSpec>) => setDesign({...design, ...part});

  async function save() {
    setSaving(true);
    await onSave(changed ? {...design, name: ownName(design.name)} : design);
    setSaving(false);
  }
  return <Dialog open size="lg" busy={saving} title="Customise" onClose={() => onClose(changed ? design : null)} footer={<div className="customise-foot">
    {changed && <button type="button" className="button secondary" disabled={saving} onClick={() => setDesign(base)}>Start again</button>}
    <button type="button" className="button primary" disabled={saving} onClick={() => void save()}>{saving ? 'Saving…' : 'Save'}</button></div>}>
    <div className="customise">
      <div className="customise-page"><PremiumInvoice design={design} content={content} background={background} label={`${base.name} with your changes`}/></div>
      <div className="customise-controls">
        <Segmented label="What to change" options={SECTIONS} value={section} onChange={setSection}/>
        <div className="customise-section">
          {section === 'colours' && <ColourSection design={design} logo={logoColours} onChange={palette => change({palette})}/>}
          {section === 'text' && <TextSection design={design} onChange={change}/>}
          {section === 'artwork' && <ArtworkSection design={design} behind={background ? 'picture' : content.seller.logo ? 'logo' : null} onChange={setDesign}/>}
        </div>
      </div>
    </div>
  </Dialog>;
}

function TextSection({design, onChange}: {design: TemplateSpec; onChange: (part: Partial<TemplateSpec>) => void}) {
  const {typography, closing} = design;
  return <>
    <div className="customise-part"><h3 id="customise-type">Headings</h3>
      <div className="customise-types" role="group" aria-labelledby="customise-type">{TYPEFACES.map(({value, label}) => <button type="button" key={value} className="chip" aria-pressed={value === typography.display}
        style={{fontFamily: DISPLAY[value]} as CSSProperties} onClick={() => onChange({typography: {...typography, display: value}})}>{label}</button>)}</div></div>
    <div className="customise-part"><h3>Closing line</h3><Chips label="Closing line" options={CLOSINGS} value={closing} onChange={value => onChange({closing: value})}/></div>
  </>;
}

function ArtworkSection({design, behind, onChange}: {design: TemplateSpec; behind: 'picture' | 'logo' | null; onChange: (design: TemplateSpec) => void}) {
  return <>
    <div className="customise-part"><h3>Style</h3><Chips label="Artwork style" options={ORNAMENTS} value={design.ornament} onChange={ornament => onChange({...design, ornament})}/></div>
    <div className="customise-part"><h3>Top corner</h3><Chips label="Top corner" options={CORNERS} value={design.header} onChange={header => onChange({...design, header})}/></div>
    {behind && <div className="customise-part"><h3>Background <span>{behind === 'picture' ? 'Your picture' : 'A faint outline of your logo'}</span></h3>
      <Segmented label="Background strength" options={STRENGTHS} value={design.backdrop ?? 'full'} onChange={strength => onChange(withStrength(design, strength))}/></div>}
  </>;
}
