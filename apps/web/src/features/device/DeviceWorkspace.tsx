import {AutomationFlight} from '../account/AutomationFlight';
import {useWorkspaceData} from '../../lib/workspace';
import {Crown, Download, FileText, Plus, Smartphone, Users, ChevronRight, WandSparkles} from 'lucide-react';
import {Icon, PageHeader} from '../../components/ui/primitives';
import {FoxChase} from '../../components/ui/FoxChase';
import {DraftInProgress} from '../invoices/DraftInProgress';
import {useDraft} from '../../lib/draft';
import type {Route} from '../../lib/router';
import './device.css';

export function PlanRequired({title,onCompare}:{title:string;onCompare:()=>void}) {
  return <section className="plan-required" aria-labelledby="locked-title">
    {title !== 'Automation' && <FoxChase moment="plan"/>}
    <div><span className="plan-eyebrow"><Icon as={Crown} size={16}/>Premium</span>
      <h2 id="locked-title">{title}</h2></div>
    {title === 'Automation' ? <>
      <AutomationFlight/>
      <p>Schedule invoices and reminders with Premium.</p>
    </> : <p>Included in monthly and annual plans.</p>}
    <button type="button" className="button primary" onClick={onCompare}>Compare plans</button>
  </section>;
}

export function DeviceWorkspace({invoices=false,onNew,onOpen}:{invoices?:boolean;onNew:()=>void;onOpen:(route:Route)=>void}) {
  const {dirty}=useDraft();
  const {local}=useWorkspaceData();
  return <section className="home device-workspace">
    <PageHeader title={invoices?'Invoices':'Home'} meta={<span className="plan-eyebrow"><Icon as={Smartphone} size={16}/>{local ? 'Local' : 'Free'}</span>}/>
    <DraftInProgress onOpen={()=>onOpen({view:'invoice-editor'})}/>
    <div className="device-hero">
      <FoxChase moment="setup"/>
      <div>
        <h2>{invoices && !dirty ? 'Your first draft' : 'Ready to invoice?'}</h2>
        <p>{local ? 'Add your client and items, then check the total.' : 'Add a client and your items, check the total and download a standard PDF.'}</p>
        <button type="button" className="button primary" onClick={onNew}><Icon as={Plus} size={18}/>New invoice</button>
      </div>
    </div>
    {!invoices && <ul className="card rows device-actions">
      {([
        [Users,'Invoice a client','Choose from your contacts',{view:'clients'}],
        [FileText,'Standard invoice','Preview the layout',{view:'templates'}],
        [WandSparkles,'Quick setup','Name, currency and payment terms',{view:'welcome'}],
        [Crown,'Compare plans','Explore Premium',{view:'premium'}],
      ] as const).map(([glyph,label,note,route])=><li className="row-item" key={label}>
        <button type="button" className="row" onClick={()=>onOpen(route)}>
          <span className="row-icon accent"><Icon as={glyph} size={19}/></span>
          <span className="row-main"><strong>{label}</strong><small>{note}</small></span><Icon as={ChevronRight} size={16}/>
        </button>
      </li>)}
    </ul>}
    <p className="device-note"><Icon as={Download} size={17}/>{local ? 'Your draft and contacts stay in this browser. Anyone using it can open them.' : 'Your draft and contacts stay in this browser until you log out. Download a PDF to keep a copy.'}</p>
  </section>;
}
