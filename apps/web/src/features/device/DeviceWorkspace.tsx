import {ReleaseNotice} from '../home/ReleaseNotice';
import {Download, FileText, Layers, Palette, Plus, Smartphone} from 'lucide-react';
import {FoxChase} from '../../components/ui/FoxChase';
import {Icon, PageHeader} from '../../components/ui/primitives';
import {useDraft} from '../../lib/draft';
import {useLargeTitle} from '../../lib/pageTitle';
import {android} from '../../utils/android';
import type {Route} from '../../lib/router';
import {AutomationFlight} from '../account/AutomationFlight';
import {FROM_CLIENT, Shortcuts, type Shortcut} from '../home/Shortcuts';
import {StartCard} from '../home/StartCard';
import {DraftInProgress} from '../invoices/DraftInProgress';
import './device.css';

export function PlanRequired({title, level = 2, onCompare}: {
  title: string; onCompare: () => void;
  /** 1 when this is the whole page. A settings page has its own title above it. */
  level?: 1 | 2;
}) {
  const Heading = `h${level}` as const, large = useLargeTitle(title);
  return <section className="plan-required" aria-labelledby="locked-title">
    {title !== 'Automation' && <FoxChase moment="plan"/>}
    <div><span className="plan-eyebrow">Premium</span>
      <Heading id="locked-title" ref={level === 1 ? large : undefined}>{title}</Heading></div>
    {title === 'Automation' ? <>
      <AutomationFlight/>
      <p>Plan reminders for your unpaid invoices. Vayad says when each one is ready, and you send it.</p>
    </> : <p>Included in monthly and annual plans.</p>}
    <button type="button" className="button primary" onClick={onCompare}>Compare plans</button>
  </section>;
}

const SET_UP: Shortcut = {icon: Palette, title: 'Quick setup', detail: 'Name, currency and payment terms', route: {view: 'welcome'}};
const NEXT: readonly Shortcut[] = [
  {...FROM_CLIENT, detail: 'Choose from your contacts'},
  {icon: FileText, title: 'Standard invoice', detail: 'Preview the layout', route: {view: 'templates'}},
  {icon: Layers, title: 'Compare plans', detail: 'Explore Premium', route: {view: 'premium'}},
];

/** Home and Invoices on the Free plan: one invoice and the contacts, all on this device. */
export function DeviceWorkspace({invoices = false, owner, onNew, onOpen}: {owner?: string|null; invoices?: boolean; onNew: () => void; onOpen: (route: Route) => void}) {
  const {dirty, draftSender} = useDraft();
  return <section className="home device-workspace">
    <PageHeader title={invoices ? 'Invoices' : 'Home'} meta={<span className="plan-eyebrow"><Icon as={Smartphone} size={16}/>Free</span>}/>
    {owner && !invoices && <ReleaseNotice key={owner} owner={owner}/>}
    <DraftInProgress onOpen={() => onOpen({view: 'invoice-editor'})}/>
    <div className="home-cards">
      <StartCard title={invoices && !dirty ? 'Your first invoice' : 'Ready to invoice?'}
        action={<button type="button" className="button primary" onClick={onNew}><Icon as={Plus} size={18}/>New invoice</button>}>
        Add a client and your items, check the total and download a standard PDF.</StartCard>
      {!invoices && <Shortcuts title={draftSender ? 'Shortcuts' : 'Get started'} items={draftSender ? NEXT : [SET_UP, ...NEXT]} onOpen={onOpen}/>}
    </div>
    <p className="device-note"><Icon as={Download} size={17}/>Your invoice and contacts stay {android ? 'on this device' : 'in this browser'} until you log out. Download a PDF to keep a copy.</p>
  </section>;
}
