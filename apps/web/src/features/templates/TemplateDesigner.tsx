import {useId, useState} from 'react';
import {Crown, ImagePlus, RefreshCw, Trash2} from 'lucide-react';
import {AriesGlyph} from '../../components/ui/AriesBotIcon';
import {Dialog} from '../../components/ui/Dialog';
import {Icon} from '../../components/ui/primitives';
import {PaperSkeleton} from '../../components/ui/Skeletons';
import type {BusinessProfile} from '../../lib/profile';
import {useBackgroundUrl} from '../design/background';
import {PremiumInvoice, type PremiumContent} from '../design/PremiumInvoice';
import type {TemplateSpec} from '../design/spec';
import {describeProblem, MAX_DESCRIPTION, MONTHLY_BACKGROUNDS, useTemplateDesigner} from './useTemplateDesigner';
import './templateDesigner.css';

const IDEAS = [
  ['Botanical', 'Sage green leaves with fine gold lines'],
  ['Art deco', 'Art deco, black and brass with fan shapes'],
  ['Watercolor', 'Soft blue watercolor wash, light and airy'],
  ['Studio grid', 'Clean geometric grid for a design studio'],
] as const;

export function TemplateDesigner({initial, profile, preview, premium, backgrounds, onClose, onApply, onUnlock}: {
  initial: string; profile: BusinessProfile | null; preview: PremiumContent; premium: boolean; backgrounds: boolean;
  onClose: () => void; onApply: (design: TemplateSpec, background: string) => Promise<void>; onUnlock: () => void;
}) {
  const [text, setText] = useState(initial.slice(0, MAX_DESCRIPTION));
  const [saving, setSaving] = useState(false);
  const {templates, index, design, background, remaining, create, choose, addBackground, removeBackground} = useTemplateDesigner(profile);
  const image = background.status === 'ready' ? background.image : '';
  const url = useBackgroundUrl(image);
  const hint = useId();
  const problem = describeProblem(text);
  const description = text.trim();
  const working = templates.status === 'loading';
  const canCreate = description.length > 2 && !problem && !working;
  const changed = templates.status === 'ready' && templates.description !== description;

  async function use() {
    if (!design || saving) return;
    setSaving(true);
    try { await onApply(design, image); } finally { setSaving(false); }
  }

  const footer = !design
    ? <button type="submit" form={hint + 'form'} className="button primary block" disabled={!canCreate}>
      <AriesGlyph size={18}/>{working ? 'Creating designs…' : 'Create designs'}</button>
    : premium
      ? <button type="button" className="button primary block" disabled={saving || background.status === 'loading'} onClick={() => void use()}>
        {saving ? 'Saving…' : 'Use for my invoices'}</button>
      : <button type="button" className="button primary block" onClick={onUnlock}><Icon as={Crown} size={17}/>Unlock with Premium</button>;

  return <Dialog open onClose={onClose} size="lg" title="Design your own" footer={footer}>
    <div className="designer" data-stage={templates.status}>
      {(design || working) && <div className="designer-page" aria-busy={working || background.status === 'loading'}>
        {design ? <div className="designer-sheet" key={templates.status + index} data-loading={background.status === 'loading'}>
          <PremiumInvoice design={design} content={preview} background={url} label={`${design.name} invoice design preview`}/>
        </div> : <PaperSkeleton label="Creating designs"/>}
      </div>}

      <div className="designer-controls">
        {templates.status === 'ready' && <>
          <div className="designer-options" role="group" aria-label="Designs">
            {templates.set.designs.map((option, i) => <button type="button" key={i} className="designer-option" aria-pressed={i === index} onClick={() => choose(i)}>
              <span className="designer-swatch" aria-hidden="true">
                <i style={{background: option.palette.primary}}/><i style={{background: option.palette.metal}}/><i style={{background: option.palette.paper}}/>
              </span>{option.name}</button>)}
          </div>
          {templates.set.source === 'built_in' && <p role="status" className="field-hint">{templates.set.note}.</p>}
          {premium && backgrounds && <div className="designer-background">
            <button type="button" className="button secondary" disabled={background.status === 'loading'} onClick={() => void addBackground()}>
              <Icon as={background.status === 'ready' ? RefreshCw : ImagePlus} size={18}/>
              {background.status === 'loading' ? 'Painting background…' : background.status === 'ready' ? 'Try another background' : 'Add a background'}
            </button>
            {background.status === 'ready' && <button type="button" className="icon-button" aria-label="Remove background" onClick={removeBackground}><Icon as={Trash2} size={18}/></button>}
          </div>}
          {premium && backgrounds && <p className="fine-print">{remaining === null
            ? `You can make ${MONTHLY_BACKGROUNDS} AI backgrounds a month. Each try that makes one counts.`
            : `${remaining} of ${MONTHLY_BACKGROUNDS} AI backgrounds left this month.`}</p>}
          {background.status === 'error' && <p role="alert" className="field-error">{background.message}</p>}
          <span className="visually-hidden" role="status">{background.status === 'ready' ? 'Background added' : ''}</span>
        </>}

        <form id={hint + 'form'} className="designer-brief" onSubmit={event => { event.preventDefault(); if (canCreate) void create(description); }}>
          <label className="field"><span className="field-label">Describe the look</span>
            <textarea data-autofocus rows={3} value={text} maxLength={MAX_DESCRIPTION} disabled={working} aria-describedby={hint}
              aria-invalid={problem !== null} placeholder="Colors, mood and motifs" onChange={event => setText(event.target.value)}/></label>
          {!design && <div className="designer-ideas" role="group" aria-label="Ideas">
            {IDEAS.map(([label, idea]) => <button type="button" key={label} className="chip" disabled={working} onClick={() => setText(idea)}>{label}</button>)}
          </div>}
          {problem && <p role="alert" className="field-error">{problem}</p>}
          {templates.status === 'error' && <p role="alert" className="field-error">{templates.message}</p>}
          {design && <button type="submit" className="button ghost" disabled={!canCreate}>
            <Icon as={RefreshCw} size={16}/>{changed ? 'Create from this description' : 'Create three more'}</button>}
        </form>
        <p id={hint} className="fine-print">This text, your business category and your logo colors go to an AI provider. We request that it keeps no copy. Your name, clients and amounts stay in Vayad.</p>
      </div>
    </div>
  </Dialog>;
}
