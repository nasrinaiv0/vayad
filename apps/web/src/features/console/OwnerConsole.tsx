import {ConsoleReleases} from './ConsoleReleases';
import {useState} from 'react';
import {Activity, Megaphone, Bot, History, LayoutDashboard, LockKeyhole, RefreshCw, ShieldCheck, Users} from 'lucide-react';
import {ServiceStatus} from '../settings/ProviderPanels';
import {ErrorState, moveRadio} from '../../components/ui/primitives';
import {PanelSkeleton} from '../../components/ui/Skeletons';
import {ConsoleAccounts} from './ConsoleAccounts';
import {ConsoleAi} from './ConsoleAi';
import {ConsoleHistory} from './ConsoleHistory';
import {ConsoleReports} from './ConsoleReports';
import {ConsoleRequests} from './ConsoleRequests';
import {isWaiting} from './consoleData';
import {useConsole} from './useConsole';
import './console.css';

type Tab = 'releases' | 'overview' | 'accounts' | 'ai' | 'requests' | 'history';
const sections = [
  ['overview', 'Overview', LayoutDashboard],
  ['accounts', 'Accounts', Users],
  ['releases','Releases',Megaphone],
  ['ai', 'AI', Bot],
  ['requests', 'Privacy', ShieldCheck],
  ['history', 'History', History],
] as const;

export default function OwnerConsole({owner, lock}: {owner: string; lock: () => void}) {
  const {state, search, setSearch, retry, busy, message, clearMessage, save} = useConsole(owner);
  const [tab, setTab] = useState<Tab>('overview');
  switch (state.status) {
    case 'loading': return <PanelSkeleton label="Opening the console" rows={4}/>;
    case 'error': return <ErrorState message="The console could not be loaded." onRetry={retry}/>;
    case 'closed': case 'verify': return <div className="owner-gate"><h1>Access unavailable</h1>
      <button className="button primary" onClick={lock}>Verify again</button></div>;
  }
  const {data} = state;
  const waiting = data.requests.filter(isWaiting).length;
  const title = sections.find(([key])=>key===tab)?.[1];
  const select = (next: Tab) => {
    clearMessage();
    if (next !== 'accounts') setSearch('');
    setTab(next);
  };
  return <div className="console owner-layout">
    <aside>
      <div className="owner-nav" role="radiogroup" aria-label="Console section" onKeyDown={moveRadio}>
        {sections.map(([key,label,Icon])=><button type="button" key={key} role="radio"
          tabIndex={key===tab?0:-1} aria-checked={key===tab} onClick={()=>select(key)}>
          <Icon size={19} aria-hidden="true"/>
          <span>{label}{key==='requests' && waiting>0 ? ' ('+waiting+')' : ''}</span>
        </button>)}
      </div>
    </aside>
    <section className="owner-main panel-stack">
      <div className="owner-title"><h1>{tab==='ai'?'AI & reports':title}</h1>
        <button type="button" aria-label="Refresh console" disabled={busy} onClick={retry}><RefreshCw size={18}/></button>
        <button type="button" onClick={lock} aria-label="Lock console"><LockKeyhole size={17}/><span>Lock</span></button>
      </div>
      <p role="status" className="console-status">{message}</p>
      {tab==='overview' && <>
        <div className="owner-metrics">
          <button onClick={()=>select('accounts')}><Users aria-hidden="true"/><span>Total accounts</span><strong>{data.accounts.total}</strong></button>
          <button onClick={()=>select('requests')}><ShieldCheck aria-hidden="true"/><span>Privacy queue</span><strong>{waiting}</strong></button>
          <button onClick={()=>select('ai')}><Bot aria-hidden="true"/><span>AI calls · 24h</span><strong>{data.ai.used}</strong></button>
        </div>
        <div className="owner-summary">
          <section className="panel-stack"><h2><Activity size={18}/> Service status</h2><ServiceStatus helpEnabled={data.ai.help}/></section>
          <section className="panel-stack">
            <h2>Recent changes</h2>
            {data.history.length ? <ConsoleHistory entries={data.history.slice(0,3)}/> : <p className="fine-print">No console changes yet.</p>}
          </section>
        </div>
      </>}
      {tab === 'accounts' && <ConsoleAccounts accounts={data.accounts} search={search} onSearch={setSearch} busy={busy} save={save}/>}
      {tab === 'releases' && <ConsoleReleases releases={data.releases ?? []} busy={busy} save={save}/>}
      {tab === 'ai' && <><ConsoleAi ai={data.ai} busy={busy} save={save}/><ConsoleReports owner={owner}/></>}
      {tab === 'requests' && <ConsoleRequests requests={data.requests} busy={busy} save={save}/>}
      {tab === 'history' && <ConsoleHistory entries={data.history}/>}
    </section>
  </div>;
}
