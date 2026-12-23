import {Activity, useState} from 'react';
import {CalendarClock, History} from 'lucide-react';
import {Icon, Segmented} from '../../components/ui/primitives';
import type {Route} from '../../lib/router';
import {AutomationStudio} from './AutomationStudio';
import {GroupCollection} from './GroupCollection';
import {useWorkspaceData} from '../../lib/workspace';
import {FollowUpSection} from '../followUps/FollowUpSection';

export function Automation({owner, onOpen}: {owner: string | null; onOpen: (next:Route) => void}) {
  const [mode, setMode] = useState<'collection'|'custom'>('collection');
  const {capabilities} = useWorkspaceData();
  return <section className="automation-page" aria-labelledby="automation-title">
    <div className="automation-head">
      <h1 id="automation-title">Automation</h1>
      <div className="button-row">
        <button type="button" className="link-button" aria-label="Recurring invoices" title="Recurring invoices" onClick={() => onOpen({view:'settings', section:'recurring'})}><Icon as={CalendarClock} size={17}/><span>Recurring</span></button>
        <button type="button" className="link-button" aria-label="History" title="History" onClick={() => onOpen({view:'settings', section:'automation-history'})}><Icon as={History} size={17}/><span>History</span></button>
      </div>
    </div>
    {owner && capabilities?.follow_ups_configured && <FollowUpSection key={owner} owner={owner} onInvoice={() => onOpen({view: 'invoice-editor'})}/>}
    <Segmented label="Workflow type" value={mode} onChange={setMode} options={[{value:'collection',label:'Group collection'},{value:'custom',label:'Custom rules'}]}/>
    <Activity mode={mode==='collection'?'visible':'hidden'}><div><GroupCollection owner={owner}/></div></Activity>
    <Activity mode={mode==='custom'?'visible':'hidden'}><div><AutomationStudio/></div></Activity>
  </section>;
}
