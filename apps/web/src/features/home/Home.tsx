import {Plus} from 'lucide-react';
import type {User} from '@supabase/supabase-js';
import {ErrorState, Icon, PageHeader} from '../../components/ui/primitives';
import {HomeSkeleton} from '../../components/ui/Skeletons';
import {useWorkspaceData} from '../../lib/workspace';
import {DraftInProgress} from '../invoices/DraftInProgress';
import type {Notices} from '../notifications/useNotices';
import {Overview} from './Overview';
import {PersonalHome, type PersonalActions} from './PersonalHome';
import {FROM_DESIGN, SET_UP, Shortcuts} from './Shortcuts';
import {StartCard} from './StartCard';

// Home keeps its header to the title and one action (owner direction): the workspace is switched from
// the profile button, and sample data is marked inside the totals card instead of a separate row.
export function Home({user, notices, demoActive, onNewInvoice, ...actions}: PersonalActions & {
  /** The signed-in subscriber, or null in the sample and signed-out workspaces. */
  user: User | null; notices: Notices; demoActive: boolean; onNewInvoice: () => void;
}) {
  const {state, retry, capabilities} = useWorkspaceData();
  const {onOpen} = actions;
  const newButton = <button type="button" className="button primary" onClick={onNewInvoice}><Icon as={Plus} size={18}/>New invoice</button>;
  const resume = <DraftInProgress onOpen={() => onOpen({view: 'invoice-editor'})}/>;
  if (user && capabilities) return <PersonalHome user={user} capabilities={capabilities} notices={notices} resume={resume} newButton={newButton} {...actions}/>;
  if (state.status === 'loading') return <section aria-label="Overview loading" className="home"><PageHeader title="Home"/><HomeSkeleton/></section>;
  if (state.status === 'error') return <section className="home"><PageHeader title="Home"/><ErrorState message={state.message} onRetry={retry}/></section>;
  if (demoActive && state.status === 'ready') return <Overview data={state.data} newButton={newButton} resume={resume} onOpen={onOpen}/>;
  return <section className="home">
    <PageHeader title="Home"/>
    {resume}
    <div className="home-cards">
      <StartCard action={newButton}>Add a client and what you did, then check the total and share it. Your invoice stays on this device.</StartCard>
      <Shortcuts title="Get started" items={[SET_UP, FROM_DESIGN]} onOpen={onOpen}/>
    </div>
  </section>;
}
