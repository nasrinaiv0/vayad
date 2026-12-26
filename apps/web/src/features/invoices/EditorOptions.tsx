import {CalendarDays, ChevronRight, CreditCard, IdCard, LayoutTemplate, NotebookPen} from 'lucide-react';
import {Icon, type IconType} from '../../components/ui/primitives';
import {formatDate} from '../../lib/format';
import {termsLabel, type Draft} from '../../lib/draft';
import type {SnapshotFields} from '../../lib/snapshotFields';
import {extraWords} from './paymentWords';

export type OptionSheet = 'dates' | 'design' | 'pay' | 'notes' | 'sender';
const firstLine = (text: string | null | undefined) => (text ?? '').trim().split('\n')[0] ?? '';

/** Everything that is already filled in or may stay empty: closed rows that show what they hold. */
export function EditorOptions({draft, fields, due, designName, onOpen}: {
  draft: Draft; fields: SnapshotFields; due: string;
  /** Null where designs do not apply, as in the sample workspace. */
  designName: string | null; onOpen: (sheet: OptionSheet) => void;
}) {
  const ways = [...(fields.payment_methods ?? []).map(method => method.name), firstLine(extraWords(fields))].filter(Boolean).join(', ');
  const said = firstLine(draft.notes) || firstLine(fields.policies);
  const from = [fields.sender?.name || fields.presentation?.sender_label, fields.draft_number, fields.reference].filter(Boolean).join(' · ');
  const terms = draft.printedTerms ?? termsLabel(draft.termsDays);
  const when = draft.termsDays === 0 ? [terms, draft.currency] : ['Due ' + formatDate(due, 'short'), terms, draft.currency];
  return <ul className="card grouped editor-options" aria-label="More details">
    <Row icon={CalendarDays} title="Dates and currency" sub={when.join(' · ')} onClick={() => onOpen('dates')}/>
    {designName !== null && <Row icon={LayoutTemplate} title="Design" sub={designName} onClick={() => onOpen('design')}/>}
    <Row icon={CreditCard} title="How to pay" sub={ways || 'Add your payment details'} onClick={() => onOpen('pay')}/>
    <Row icon={NotebookPen} title="Notes and terms" sub={said || 'Add a note, terms or policies'} onClick={() => onOpen('notes')}/>
    <Row icon={IdCard} title="Sender and references" sub={from || 'Add your business or your name'} onClick={() => onOpen('sender')}/>
  </ul>;
}

/** Looks like a row in Settings. Its spoken name also says what the row holds, because that is what is written on it. */
function Row({icon, title, sub, onClick}: {icon: IconType; title: string; sub: string; onClick: () => void}) {
  return <li className="grouped-row-wrap"><button type="button" className="grouped-row" onClick={onClick}>
    <span className="grouped-icon"><Icon as={icon} size={19}/></span>
    <span className="grouped-label"><span>{title}</span> <small>{sub}</small></span>
    <span className="row-chevron" aria-hidden="true"><Icon as={ChevronRight} size={17}/></span>
  </button></li>;
}
