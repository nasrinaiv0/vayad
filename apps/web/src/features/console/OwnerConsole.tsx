import {useState} from 'react';
import {TicketCheck} from 'lucide-react';
import {formatDate} from '../../lib/format';
import {ToggleRow} from '../settings/SettingsParts';
import type {User} from '@supabase/supabase-js';
import {ErrorState, Segmented} from '../../components/ui/primitives';
import {PanelSkeleton} from '../../components/ui/Skeletons';
import {SignInPrompt} from '../../components/ui/SignInPrompt';
import {workspace} from '../../utils/supabase/client';
import {ConsoleAccounts} from './ConsoleAccounts';
import {ConsoleAi} from './ConsoleAi';
import {ConsoleHistory} from './ConsoleHistory';
import {ConsoleReports} from './ConsoleReports';
import {ConsoleRequests} from './ConsoleRequests';
import {isWaiting} from './consoleData';
import {useConsole} from './useConsole';
import './console.css';

type Tab = 'accounts' | 'ai' | 'requests' | 'history';

export default function OwnerConsole({user, onSignIn, onTwoFactor}: {user: User | null; onSignIn: () => void; onTwoFactor: () => void}) {
  if (!user || !workspace) return <SignInPrompt title="Sign in to continue" onSignIn={onSignIn} available={workspace !== null}>
    This page is for the owner of Vayad.</SignInPrompt>;
  return <Console key={user.id} owner={user.id} onTwoFactor={onTwoFactor}/>;
}

function Console({owner, onTwoFactor}: {owner: string; onTwoFactor: () => void}) {
  const {state, search, setSearch, retry, busy, message, clearMessage, save} = useConsole(owner);
  const [tab, setTab] = useState<Tab>('accounts');

  switch (state.status) {
    case 'loading': return <PanelSkeleton label="Opening the console" rows={4}/>;
    case 'error': return <ErrorState message="The console could not be loaded." onRetry={retry}/>;
    case 'closed': return <section className="card panel-card"><h2>This page isn’t available</h2>
      <p>It’s only for the owner of Vayad. If that’s you, sign in with your owner account.</p></section>;
    case 'verify': return <section className="card panel-card"><h2>Turn on two-factor authentication</h2>
      <p>The console can change other people’s accounts, so it needs a code from your phone as well as your sign-in.</p>
      <div><button type="button" className="button primary" onClick={onTwoFactor}>Set it up</button></div></section>;
  }
  const {data} = state;
  const {review} = data;
  const waiting = data.requests.filter(isWaiting).length;
  return <div className="console panel-stack">
    <Segmented label="Console section" value={tab} onChange={next => { clearMessage(); setTab(next); }} options={[
      {value: 'accounts', label: 'Accounts'}, {value: 'ai', label: 'AI'},
      {value: 'requests', label: waiting ? `Privacy (${waiting})` : 'Privacy'}, {value: 'history', label: 'History'}]}/>
    <p role="status" className="console-status">{message}</p>
    {tab === 'accounts' && review && <ul className="card grouped">
      <ToggleRow icon={TicketCheck} title="Reviewer access" checked={review.enabled} disabled={busy}
        sub={review.until ? (Date.parse(review.until) <= Date.now()
          ? 'The review year ended on ' + formatDate(review.until)
          : (review.enabled ? 'Premium until ' : 'Paused. Original end date ') + formatDate(review.until))
          : 'One year of Premium for the invited tester.'}
        onChange={on=>void save({type:'review', on, version:review.version}, on ? 'Reviewer access turned on.' : 'Reviewer access turned off.')}/>
    </ul>}
    {tab === 'accounts' && <ConsoleAccounts accounts={data.accounts} search={search} onSearch={setSearch} busy={busy} save={save}/>}
    {tab === 'ai' && <><ConsoleAi ai={data.ai} busy={busy} save={save}/><ConsoleReports owner={owner}/></>}
    {tab === 'requests' && <ConsoleRequests requests={data.requests} busy={busy} save={save}/>}
    {tab === 'history' && <ConsoleHistory entries={data.history}/>}
  </div>;
}
