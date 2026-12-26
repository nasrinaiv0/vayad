import {CalendarDays, CreditCard, Hash, IdCard, LayoutTemplate, NotebookPen, Type} from 'lucide-react';
import {formatDate} from '../../lib/format';
import {termsLabel, type Draft} from '../../lib/draft';
import type {SnapshotFields} from '../../lib/snapshotFields';
import {documentTitle} from '../design/documentTitle';
import {LinkRow} from '../settings/SettingsParts';
import {extraWords} from './paymentWords';

export type OptionSheet = 'number' | 'title' | 'dates' | 'design' | 'pay' | 'notes' | 'sender';
const firstLine = (text: string | null | undefined) => (text ?? '').trim().split('\n')[0] ?? '';

/** Everything that is already filled in or may stay empty: closed rows that show what they hold. */
export function EditorOptions({draft, fields, due, designName, onOpen}: {
  draft: Draft; fields: SnapshotFields; due: string;
  /** Null where designs do not apply, as in the sample workspace. */
  designName: string | null; onOpen: (sheet: OptionSheet) => void;
}) {
  const ways = [...(fields.payment_methods ?? []).map(method => method.name), firstLine(extraWords(fields))].filter(Boolean).join(', ');
  const said = firstLine(draft.notes) || firstLine(fields.policies);
  const from = [fields.sender?.name || fields.presentation?.sender_label, fields.reference].filter(Boolean).join(' · ');
  const terms = draft.printedTerms ?? termsLabel(draft.termsDays);
  const when = draft.termsDays === 0 ? [terms, draft.currency] : ['Due ' + formatDate(due, 'short'), terms, draft.currency];
  return <ul className="card grouped editor-options" aria-label="More details">
    <LinkRow icon={Hash} title="Invoice number" sub={fields.draft_number?.trim() || (draft.cloud ? 'No number' : 'Added when you save')} onClick={() => onOpen('number')}/>
    <LinkRow icon={Type} title="Title" sub={documentTitle(fields)} onClick={() => onOpen('title')}/>
    <LinkRow icon={CalendarDays} title="Dates and currency" sub={when.join(' · ')} onClick={() => onOpen('dates')}/>
    {designName !== null && <LinkRow icon={LayoutTemplate} title="Design" sub={designName} onClick={() => onOpen('design')}/>}
    <LinkRow icon={CreditCard} title="How to pay" sub={ways || 'Add your payment details'} onClick={() => onOpen('pay')}/>
    <LinkRow icon={NotebookPen} title="Notes and terms" sub={said || 'Add a note, terms or policies'} onClick={() => onOpen('notes')}/>
    <LinkRow icon={IdCard} title="Sender and references" sub={from || 'Add your business or your name'} onClick={() => onOpen('sender')}/>
  </ul>;
}
