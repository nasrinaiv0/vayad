import {CalendarClock, History} from 'lucide-react';
import {Icon, PageHeader} from '../../components/ui/primitives';
import type {Draft} from '../../lib/draft';
import type {Route} from '../../lib/router';
import {useWorkspaceData} from '../../lib/workspace';
import {FollowUpSection} from '../followUps/FollowUpSection';
import {GroupCollection} from './GroupCollection';

export function Automation({owner, onOpen, onOpenInvoice}: {owner: string | null; onOpen: (next: Route) => void; onOpenInvoice?: (invoice: Draft) => void}) {
  const {capabilities} = useWorkspaceData();
  return <section className="automation-page" aria-label="Automation">
    <PageHeader title="Automation" action={<div className="automation-links">
      <button type="button" className="link-button" aria-label="Recurring invoices" title="Recurring invoices" onClick={() => onOpen({view: 'settings', section: 'recurring'})}><Icon as={CalendarClock} size={17}/><span>Recurring</span></button>
      <button type="button" className="link-button" aria-label="History" title="History" onClick={() => onOpen({view: 'settings', section: 'automation-history'})}><Icon as={History} size={17}/><span>History</span></button>
    </div>}/>
    {owner && capabilities?.follow_ups_configured && <FollowUpSection key={owner} owner={owner} onInvoice={() => onOpen({view: 'invoice-editor'})}/>}
    <GroupCollection owner={owner} onOpen={onOpen} onOpenInvoice={onOpenInvoice}/>
  </section>;
}
