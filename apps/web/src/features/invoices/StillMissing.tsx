import {FileText, Tag, UserRound} from 'lucide-react';
import type {IconType} from '../../components/ui/primitives';
import {isBlankDraftLine, type Draft} from '../../lib/draft';
import {LinkRow} from '../settings/SettingsParts';

export type Missing = 'client' | 'item' | 'price';
const WORDS: Record<Missing, {icon: IconType; title: string; sub: string}> = {
  client: {icon: UserRound, title: 'Choose a client', sub: 'The page doesn’t say who it is for'},
  item: {icon: FileText, title: 'Add an item', sub: 'What you provided and its price'},
  price: {icon: Tag, title: 'Add a price', sub: 'Every item costs nothing'},
};

/** What a client would miss on the page. Only an invoice without any item can't go out: something may well cost nothing. */
export function missingFrom(draft: Draft): Missing[] {
  return [
    ...(draft.clientName.trim() ? [] : ['client' as const]),
    ...(isBlankDraftLine(draft.lines) ? ['item' as const] : draft.lines.every(line => !Number(line.unit_price)) ? ['price' as const] : []),
  ];
}

export function StillMissing({missing, onFix}: {missing: readonly Missing[]; onFix: (what: Missing) => void}) {
  if (!missing.length) return null;
  return <section className="still-missing" aria-labelledby="still-missing">
    <h2 id="still-missing" className="block-title">Still missing</h2>
    <ul className="card grouped editor-options">{missing.map(what => <LinkRow key={what} {...WORDS[what]} onClick={() => onFix(what)}/>)}</ul>
  </section>;
}
