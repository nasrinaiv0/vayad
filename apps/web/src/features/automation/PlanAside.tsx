import type {ReactNode} from 'react';
import {CheckCheck, ChevronDown, ChevronRight, History, Phone, ReceiptText, type LucideIcon} from 'lucide-react';
import {Icon} from '../../components/ui/primitives';
import type {RecordPage} from './OutcomeSheets';

const PAGES: ReadonlyArray<{page: RecordPage; title: string; hint: string; icon: LucideIcon}> = [
  {page: 'finish', title: 'Finish or review', hint: 'Settlement and reply checks', icon: CheckCheck},
  {page: 'day-7', title: 'Day 7 profile', hint: 'View recorded activity', icon: ReceiptText},
  {page: 'day-30', title: 'Day 30 profile', hint: 'View recorded activity', icon: ReceiptText},
  {page: 'sms', title: 'No response after three attempts?', hint: 'Owner SMS unavailable', icon: Phone},
];

export function FlowRow({icon, title, hint, className = '', onOpen}: {icon: LucideIcon; title: string; hint: ReactNode; className?: string; onOpen: () => void}) {
  return <button type="button" className={'flow-node ' + className} aria-haspopup="dialog" onClick={onOpen}>
    <span><Icon as={icon} size={19}/></span>
    <span><strong>{title}</strong><small>{hint}</small></span>
    <Icon as={ChevronRight} size={17}/>
  </button>;
}

/** What happens after the reminders, folded away until someone wants it. */
export function ActivityCard({busy, onOpen}: {busy: boolean; onOpen: (page: RecordPage) => void}) {
  return <section className="card map-follow-up" inert={busy}><details>
    <summary>
      <span className="follow-up-icon"><Icon as={History} size={19}/></span>
      <span><strong>Activity and delivery</strong><small>What happens after the reminders</small></span>
      <Icon as={ChevronDown} size={18}/>
    </summary>
    {PAGES.map(({page, ...row}) => <FlowRow key={page} {...row} className={'flow-' + page} onOpen={() => onOpen(page)}/>)}
  </details></section>;
}
