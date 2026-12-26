import {useState} from 'react';
import {Ban, CheckCircle2, ChevronRight, CircleAlert, Plus, Send, UserRound} from 'lucide-react';
import {Icon} from '../../components/ui/primitives';
import {SignInPrompt} from '../../components/ui/SignInPrompt';
import {formatDate} from '../../lib/format';
import type {Route} from '../../lib/router';
import {ConnectMailDialog, ProviderMark} from './MailConnect';
import {MailAccountDialog} from './MailAccountDialog';
import {MailMoreMenu} from './MailMoreMenu';
import {PROVIDER_HOST, PROVIDER_NAME, type MailProvider, type Mailbox} from './mailApi';
import {useMailboxes, useMailWorkspace, useReturnedConnection, type Notice} from './mailHooks';
import './mail.css';

const ABOUT: Record<MailProvider, string> = {
  gmail: 'Send invoices and reminders from your Gmail address.',
  outlook: 'Send invoices and reminders from your Outlook or Microsoft 365 address.',
};

/** What Vayad may do with a connected mailbox: the same three facts the consent pop-up states. */
const PERMISSIONS = [
  {icon: Send, label: 'Send email as you', value: 'Allowed'},
  {icon: UserRound, label: 'See your email address', value: 'Allowed'},
  {icon: Ban, label: 'Read, search or delete mail', value: 'Never'},
] as const;

const since = (box: Mailbox) => box.ready ? 'Ready · since ' + formatDate(box.connected_at.slice(0, 10), 'short') : 'Needs reconnecting';

/** Settings › Connected Accounts › Gmail or Outlook. */
export function MailProviderPage({provider, owner, available, onSignIn, onOpen}: {
  provider: MailProvider; owner: string | null; available: boolean; onSignIn: () => void; onOpen: (route: Route) => void;
}) {
  return <div className="mail-page">
    <header className="card mail-hero">
      <ProviderMark provider={provider} size={40} className="mail-hero-mark"/>
      <h2>{PROVIDER_NAME[provider]}</h2>
      <p>{ABOUT[provider]}</p>
    </header>
    {owner ? <Accounts provider={provider} owner={owner} available={available} onOpen={onOpen}/>
      : <SignInPrompt title={'Connect ' + PROVIDER_NAME[provider]} onSignIn={onSignIn}>Sign in to connect an account so reminders send from your own address.</SignInPrompt>}
    <section className="settings-group" aria-labelledby="mail-permissions">
      <h2 id="mail-permissions">Permissions</h2>
      <ul className="card grouped">{PERMISSIONS.map(p => <li key={p.label} className="grouped-row">
        <span className="grouped-icon"><Icon as={p.icon} size={19}/></span>
        <span className="grouped-label">{p.label}</span>
        <span className={'mail-permission' + (p.value === 'Never' ? ' never' : '')}>{p.value}</span>
      </li>)}</ul>
    </section>
  </div>;
}

function Accounts({provider, owner, available, onOpen}: {provider: MailProvider; owner: string; available: boolean; onOpen: (route: Route) => void}) {
  const {workspaces, list, member, choose} = useMailWorkspace(owner);
  const {state, reload} = useMailboxes(available ? member : undefined);
  const [notice, setNotice] = useState<Notice>(null);
  const [connecting, setConnecting] = useState(false);
  const [open, setOpen] = useState<Mailbox | null>(null);
  useReturnedConnection(provider, owner, list, workspaces.status === 'ready', setNotice, reload);
  const boxes = state.status === 'ready' ? state.data.items.filter(box => box.provider === provider) : [];

  return <>
    {notice && <p className={'mail-notice mail-notice-' + notice.tone} role={notice.tone === 'danger' ? 'alert' : 'status'}>
      <Icon as={notice.tone === 'positive' ? CheckCircle2 : CircleAlert} size={18}/><span>{notice.text}</span>
      {notice.tone === 'positive' && <button type="button" className="link-button" onClick={() => onOpen({view: 'automation'})}>Open Automation</button>}
    </p>}
    <section className="settings-group" aria-labelledby="mail-accounts">
      <div className="mail-section-head">
        <h2 id="mail-accounts">Connected accounts</h2>
        {member && available && <MailMoreMenu provider={provider} member={member} boxes={boxes} onReload={reload} onNotice={setNotice}/>}
      </div>
      {workspaces.status === 'error' ? <p className="mail-error" role="alert">{workspaces.message}</p>
        : workspaces.status === 'ready' && !member ? <p className="mail-note">Email accounts connect to a business workspace where you’re an owner or admin.</p>
        : <ul className="card grouped mail-accounts" aria-busy={state.status === 'loading' && available}>
          {boxes.map(box => <li key={box.id} className="grouped-row-wrap">
            <button type="button" className="grouped-row" onClick={() => setOpen(box)} aria-label={'Manage ' + box.sender}>
              <span className="grouped-icon mail-avatar" aria-hidden="true">{box.sender.charAt(0).toUpperCase()}</span>
              <span className="grouped-label"><span className="mail-address">{box.sender}</span><small>{since(box)}</small></span>
              <Icon as={ChevronRight} size={18}/>
            </button>
          </li>)}
          <li className="grouped-row-wrap">
            <button type="button" className="grouped-row" disabled={!available || !member} onClick={() => setConnecting(true)}>
              <span className="grouped-icon mail-add" aria-hidden="true"><Icon as={Plus} size={18}/></span>
              <span className="grouped-label">{boxes.length ? 'Connect another account' : 'Connect an account'}
                {!available && <small>Not set up on this deployment yet</small>}</span>
            </button>
          </li>
        </ul>}
      {state.status === 'error' && available && <p className="mail-error" role="alert">{state.message} <button type="button" className="link-button" onClick={reload}>Try again</button></p>}
    </section>
    <section className="settings-group" aria-labelledby="mail-settings">
      <h2 id="mail-settings">Settings</h2>
      <ul className="card grouped">
        <li className="grouped-row mail-setting">
          <span className="grouped-label">Business workspace<small>Accounts belong to one workspace</small></span>
          {list.length > 1 ? <select aria-label="Business workspace" value={member?.id ?? ''} onChange={e => { choose(e.target.value); setNotice(null); }}>
            {list.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}</select>
            : <span className="mail-setting-value">{member?.name ?? 'None yet'}</span>}
        </li>
        <li className="grouped-row mail-setting">
          <span className="grouped-label">Sending<small>Turns on after {PROVIDER_HOST[provider]}’s app review</small></span>
          <span className="mail-setting-value">Off</span>
        </li>
      </ul>
    </section>
    {connecting && member && <ConnectMailDialog provider={provider} member={member} onClose={() => setConnecting(false)}/>}
    {open && member && <MailAccountDialog member={member} mailbox={open} onClose={() => setOpen(null)}
      onReconnect={() => { setOpen(null); setConnecting(true); }}
      onRemoved={text => { setOpen(null); setNotice({tone: 'positive', text}); reload(); }}/>}
  </>;
}
