import {Check, LockKeyhole} from 'lucide-react';
import {Icon} from '../../components/ui/primitives';
import {PremiumInvoice, type PremiumContent} from '../design/PremiumInvoice';
import type {TemplateSpec} from '../design/spec';
import {choicesFor, same} from './choices';
import {StandardPage} from './StandardPage';
import './designGallery.css';

/** Every design at once. Choosing one opens it in the carousel, where it can be used. */
export function DesignGrid({designs, current, content, background, premium, signedOut, onOpen}: {
  designs: readonly TemplateSpec[]; current: TemplateSpec | null; content: PremiumContent; background: string | null; premium: boolean; signedOut: boolean;
  onOpen: (design: TemplateSpec | null) => void;
}) {
  return <ul className="designs-grid" aria-label="All designs">{choicesFor([current], designs).map(({key, name, design}) => {
    const used = !signedOut && same(design, current), locked = design !== null && !premium;
    return <li key={key}><button type="button" className="design-tile" data-locked={locked} aria-current={used || undefined} onClick={() => onOpen(design)}>
      <span className={'design-frame' + (design ? '' : ' is-standard')} aria-hidden="true">
        {design ? <PremiumInvoice design={design} content={content} background={used ? background : null}/> : <StandardPage content={content}/>}</span>
      <span className="design-meta"><strong>{name}</strong>
        {used ? <span className="design-state"><Icon as={Check} size={14}/>In use</span>
          : locked && <span className="design-state"><Icon as={LockKeyhole} size={13}/>Premium<span className="visually-hidden"> locked</span></span>}</span>
    </button></li>;
  })}</ul>;
}
