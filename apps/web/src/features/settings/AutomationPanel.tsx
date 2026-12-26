import {lazy, Suspense} from 'react';
import type {User} from '@supabase/supabase-js';
import {CalendarClock, History, Repeat} from 'lucide-react';
import {Toggle} from '../../components/ui/primitives';
import {PanelSkeleton} from '../../components/ui/Skeletons';
import {activityText, formatInstant} from '../../lib/format';
import type {Route} from '../../lib/router';
import {useWorkspaceData} from '../../lib/workspace';
import {useAiConsent} from '../chat/consent';
import {RecurringDraftHistory} from './RecurringDrafts';
import {Block, LinkRow} from './SettingsParts';

const CollectionHistory = lazy(() => import('../automation/CollectionHistory'));

export function AutomationPanel({account, allowHelp, setAllowHelp, onOpen}: {
  /** The signed-in account, or null when nobody is signed in or the sample workspace is open. */
  account: User | null; allowHelp: boolean; setAllowHelp: (allowed: boolean) => void; onOpen: (route: Route) => void;
}) {
  return <div className="panel-stack">
    <Block anchor="schedules" title="Schedules and reminders">
      <ul className="card grouped">
        <LinkRow icon={Repeat} title="Recurring invoices" sub="Invoices that repeat on a schedule" onClick={() => onOpen({view: 'settings', section: 'recurring'})}/>
        <LinkRow icon={CalendarClock} title="Automated reminders" sub="Plan a follow-up and see it first" onClick={() => onOpen({view: 'automation'})}/>
        <LinkRow icon={History} title="Automation history" sub="What your schedules made" onClick={() => onOpen({view: 'settings', section: 'automation-history'})}/>
      </ul>
      <p className="fine-print">Vayad never sends anything from a preview.</p>
    </Block>
    <Block anchor="ai" title="Aries"><AriesChoice account={account} allowHelp={allowHelp} setAllowHelp={setAllowHelp}/></Block>
  </div>;
}

/** The switches for what Aries may send, with what goes and what never goes. */
function AriesChoice({account, allowHelp, setAllowHelp}: {account: User | null; allowHelp: boolean; setAllowHelp: (allowed: boolean) => void}) {
  const {capabilities} = useWorkspaceData();
  const ready = capabilities?.ai_assistant === true;
  const [designs, setDesigns] = useAiConsent(account?.id ?? null, 'designs');
  const offersDesigns = capabilities?.ai_designs_configured === true || capabilities?.ai_backgrounds_configured === true;
  return <section className="card panel-card" aria-label="What Aries may send">
    <p>Aries is an AI assistant. It writes, suggests and explains. It never sends, issues, pays or deletes anything for you.</p>
    <ul className="toggle-list"><li><span>AI answers</span><Toggle label="AI answers" checked={allowHelp}
      disabled={!account || !ready} onChange={setAllowHelp}/></li></ul>
    <p className="fine-print">{!account ? 'Sign in to your own workspace to use this.' : ready
      ? 'Off until you allow it. Your choice stays with this account on this device until you turn it off or sign out.' : 'Not available right now. Aries still helps with what it can do on this device.'}</p>
    <dl className="facts">
      <div><dt>What is sent</dt><dd>What you type to Aries, the recent messages of that chat, your currency and today’s date</dd></div>
      <div><dt>What is never sent</dt><dd>Your client list, saved invoices and bank details</dd></div>
      <div><dt>Who receives it</dt><dd>An AI provider, through OpenRouter. We ask it to keep no copy.</dd></div>
    </dl>
    <ul className="toggle-list"><li><span>AI designs</span><Toggle label="AI designs" checked={designs}
      disabled={!account || !(offersDesigns || designs)} onChange={setDesigns}/></li></ul>
    <p className="fine-print">Template designs and page backgrounds are separate. They send the look you describe, your business category and your colors, and only when you ask for them.</p>
  </section>;
}

export function AutomationHistory({user, demoActive, onSignIn}: {user: User | null; demoActive: boolean; onSignIn: () => void}) {
  const {capabilities} = useWorkspaceData();
  if (demoActive) return <SampleHistory/>;
  const drafts = <RecurringDraftHistory key={user?.id} user={user} onSignIn={onSignIn}/>;
  if (!user || !capabilities?.group_collection_sandbox_configured) return drafts;
  return <Suspense fallback={<PanelSkeleton label="Opening history" rows={3}/>}>
    <CollectionHistory key={user.id} owner={user.id}>{drafts}</CollectionHistory>
  </Suspense>;
}

function SampleHistory() {
  const {state} = useWorkspaceData();
  if (state.status !== 'ready') return <p className="muted-note">No automation activity in this workspace.</p>;
  const items = state.data.clients
    .flatMap(client => client.activity.filter(entry => entry.kind.startsWith('automation') || entry.kind.startsWith('email')).map(entry => ({...entry, client: client.name})))
    .sort((a, b) => b.at.localeCompare(a.at)).slice(0, 30);
  return <div className="card panel-card"><p className="fine-print">Fictional sample data.</p>
    <ol className="timeline">{items.map((entry, i) => <li key={i}><span className="timeline-dot" aria-hidden="true"/>
      <span className="timeline-body"><strong>{activityText(entry.summary)}</strong>
        <small>{entry.client}{entry.invoice_number ? ' · ' + entry.invoice_number : ''} · {formatInstant(entry.at, state.data.timezone)}</small></span></li>)}</ol></div>;
}
