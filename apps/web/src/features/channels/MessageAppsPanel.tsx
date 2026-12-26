import {useState} from 'react';
import type {User} from '@supabase/supabase-js';
import {PanelSkeleton} from '../../components/ui/Skeletons';
import {SignInPrompt} from '../../components/ui/SignInPrompt';
import {useSubscription} from '../../lib/entitlement';
import {t} from '../../lib/i18n';
import {navigate} from '../../lib/router';
import {useWorkspaceData} from '../../lib/workspace';
import {labelOf} from '../send/reminderMessage';
import {usePlans} from '../send/usePlans';
import {AppRow} from './AppRow';
import {AppSheet} from './AppSheet';
import {ConnectApp} from './ConnectApp';
import {useMessageApps, type MessageApps} from './messageApps';
import {SendForMe} from './SendForMe';
import {CHANNEL_ORDER, WAY_NAME, type Provider, type Way} from './ways';
import './channels.css';

/** Settings › Message apps: the business's own accounts that can send reminders by themselves. */
export function MessageAppsPanel({user, onSignIn}: {user: User | null; onSignIn: () => void}) {
  return user ? <Apps key={user.id} owner={user.id}/>
    : <SignInPrompt title={t('Sign in to connect an app')} onSignIn={onSignIn}>{t('Then you see which of your apps can send reminders.')}</SignInPrompt>;
}

const first = (providers: readonly Provider[]): readonly [Provider, ...Provider[]] | null => {
  const [one, ...more] = providers;
  return one ? [one, ...more] : null;
};

function Apps({owner}: {owner: string}) {
  const known = useWorkspaceData().capabilities !== null, paid = useSubscription();
  const {state, reload, replace} = useMessageApps(owner);
  const [sheet, setSheet] = useState<{at: 'connect' | 'manage'; way: Way} | null>(null);
  const [said, setSaid] = useState('');
  if (state.status === 'loading' || !known) return <PanelSkeleton label={t('Loading your apps')} rows={4}/>;
  if (state.status === 'error') return <div className="card panel-card"><p role="alert">{state.message}</p><div><button type="button" className="button secondary" onClick={reload}>{t('Try again')}</button></div></div>;

  const {data} = state, open = data.ways.find(({way}) => way === sheet?.way), providers = paid ? first(open?.providers ?? []) : null;
  const connected = data.ways.some(({account}) => account);
  const shown = CHANNEL_ORDER.flatMap(way => data.ways.filter(one => one.way === way && (paid || one.account)));
  const done = (apps: MessageApps, text: string) => { setSheet(null); replace(apps); setSaid(text); };
  return <div className="panel-stack">
    {paid ? <p className="scope-note">{data.available ? t('Connect your own account and Vayad can send the reminders you approve. Your client says yes first.')
      : t('Vayad can’t send by itself in these apps yet. It gets each reminder ready, and you send it.')}</p>
      : <div className="card panel-card"><p>{data.available ? t('With Premium, Vayad can send the reminders you approve from your own Telegram, WhatsApp, LINE or SMS account.')
        : t('With Premium, Vayad gets each reminder ready on its day, and you send it from your own app. It can’t send by itself yet.')}</p>
        <div><button type="button" className="button secondary" onClick={() => navigate({view: 'premium'})}>{t('Compare plans')}</button></div></div>}
    {shown.length > 0 && <ul className="card grouped">{shown.map(({way, providers: offered, account}) => <AppRow key={way} way={way} possible={offered.length > 0} account={account}
      onOpen={() => { setSaid(''); setSheet({at: account ? 'manage' : 'connect', way}); }}/>)}</ul>}
    <p role="status" className="field-hint">{said}</p>
    {paid && connected && <Planned owner={owner}/>}
    <p className="fine-print">{t('Vayad can’t send by itself in Messenger, Instagram and Viber. It gets those messages ready, and you send them.')}</p>
    {sheet?.at === 'connect' && providers && <ConnectApp owner={owner} way={sheet.way} providers={providers} apps={data} onClose={() => setSheet(null)}
      onConnected={apps => {
        const waiting = apps.ways.find(({way}) => way === sheet.way)?.account?.state === 'waiting';
        done(apps, waiting ? '' : t('{app} is connected.', {app: WAY_NAME[sheet.way]}));
        if (waiting) setSheet({at: 'manage', way: sheet.way});
      }}/>}
    {sheet?.at === 'manage' && open?.account && <AppSheet owner={owner} account={open.account} onClose={() => setSheet(null)} onChecked={replace}
      onAgain={providers ? () => setSheet({at: 'connect', way: open.way}) : undefined} onDisconnected={apps => done(apps, t('{app} is disconnected.', {app: WAY_NAME[open.way]}))}/>}
  </div>;
}

/** The plans that are running, and which of them Vayad sends. */
function Planned({owner}: {owner: string}) {
  const {plans, reload} = usePlans(owner);
  const running = plans.status === 'ready' ? plans.plans.filter(({state}) => state === 'running' || state === 'paused') : [];
  if (running.length === 0) return null;
  return <section className="settings-group" aria-labelledby="planned-reminders"><h2 id="planned-reminders">{t('Planned reminders')}</h2>
    <ul className="card grouped">{running.map(plan => <li key={plan.id} className="grouped-row-wrap">
      <SendForMe owner={owner} plan={plan} title={plan.client ? t('{invoice} for {client}', {invoice: labelOf(plan), client: plan.client.name}) : labelOf(plan)} onChanged={() => { reload().catch(() => { /* the list is read again on return */ }); }}/></li>)}</ul></section>;
}
