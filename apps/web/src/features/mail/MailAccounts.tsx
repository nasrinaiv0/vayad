import {useCallback, useEffect, useRef, useState, type ReactNode} from 'react';
import {CheckCircle2, CircleAlert} from 'lucide-react';
import {Dialog} from '../../components/ui/Dialog';
import {Badge, Icon} from '../../components/ui/primitives';
import {formatDate} from '../../lib/format';
import {memberships, type Membership} from '../automation/collection';
import {ConnectMailDialog, ProviderMark} from './MailConnect';
import {completeMailbox, disconnectMailbox, listMailboxes, mailError, MAIL_PROVIDERS, PROVIDER_NAME,
  type MailProvider, type Mailbox, type Mailboxes} from './mailApi';
import {peekMailReturn, takeMailReturn} from './mailReturn';

type Load<T> = {status: 'loading'} | {status: 'error'; message: string} | {status: 'ready'; data: T};
type Notice = {tone: 'positive' | 'danger'; text: string} | null;

const RETURN_TEXT = {
  denied: 'The connection was cancelled on the provider’s page. Nothing was connected.',
  failed: 'The provider couldn’t complete the connection. Try again.',
  stale: 'That connection link expired or was opened in another tab. Start again.',
} as const;

/** Business workspaces this account can manage. A returning connection selects its own workspace. */
export function useManagedWorkspaces(owner: string): Load<Membership[]> {
  const [state, setState] = useState<Load<Membership[]>>({status: 'loading'});
  useEffect(() => {
    const controller = new AbortController();
    memberships(owner, controller.signal)
      .then(rows => { if (!controller.signal.aborted) setState({status: 'ready', data: rows.filter(r => r.manage)}); })
      .catch(e => { if (!controller.signal.aborted) setState({status: 'error', message: mailError(e)}); });
    return () => controller.abort();
  }, [owner]);
  return state;
}

export function useMailboxes(member: Membership | undefined) {
  const [state, setState] = useState<Load<Mailboxes>>({status: 'loading'});
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!member) return undefined;
    const controller = new AbortController();
    setState({status: 'loading'});
    listMailboxes(member, controller.signal)
      .then(data => { if (!controller.signal.aborted) setState({status: 'ready', data}); })
      .catch(e => { if (!controller.signal.aborted) setState({status: 'error', message: mailError(e)}); });
    return () => controller.abort();
  }, [member, version]);
  return {state, reload: useCallback(() => setVersion(n => n + 1), [])};
}

/** Settings › Connected Accounts › Email: pick the workspace, connect, see and disconnect mailboxes. */
export function MailAccounts({owner, available, onOpenAutomation}: {
  owner: string; available: Record<MailProvider, boolean>; onOpenAutomation: () => void;
}) {
  const workspaces = useManagedWorkspaces(owner);
  const [chosen, choose] = useState(() => {
    const back = peekMailReturn();
    return back?.kind === 'code' && back.owner === owner ? back.workspace : '';
  });
  const list = workspaces.status === 'ready' ? workspaces.data : [];
  const member = list.find(w => w.id === chosen) ?? list[0];
  const {state, reload} = useMailboxes(member);
  const [notice, setNotice] = useState<Notice>(null);
  const [connecting, setConnecting] = useState<MailProvider | null>(null);
  const [removing, setRemoving] = useState<Mailbox | null>(null);
  useReturnedConnection(owner, list, workspaces.status === 'ready', setNotice, reload);

  if (!Object.values(available).some(Boolean)) {
    return <ProviderList>{MAIL_PROVIDERS.map(p => <ProviderRow key={p} provider={p} status={<Badge>Not set up yet</Badge>}/>)}</ProviderList>;
  }
  if (workspaces.status === 'loading') return <p className="mail-note" role="status">Checking your workspaces…</p>;
  if (workspaces.status === 'error') return <p className="mail-error" role="alert">{workspaces.message}</p>;
  if (!member) return <p className="mail-note">Email accounts connect to a business workspace. Ask its owner to make you an admin, or connect from a workspace you own.</p>;

  const mailboxes = state.status === 'ready' ? state.data.items : [];
  return <div className="mail-accounts">
    {list.length > 1 && <label className="field">Business workspace
      <select value={member.id} onChange={e => { choose(e.target.value); setNotice(null); }}>{list.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}</select></label>}
    {notice && <p className={'mail-notice mail-notice-' + notice.tone} role={notice.tone === 'danger' ? 'alert' : 'status'}>
      <Icon as={notice.tone === 'positive' ? CheckCircle2 : CircleAlert} size={18}/><span>{notice.text}</span>
      {notice.tone === 'positive' && <button type="button" className="link-button" onClick={onOpenAutomation}>Open Automation</button>}
    </p>}
    {state.status === 'error' && <p className="mail-error" role="alert">{state.message} <button type="button" className="link-button" onClick={reload}>Try again</button></p>}
    <ProviderList busy={state.status === 'loading'}>
      {MAIL_PROVIDERS.map(provider => {
        const own = mailboxes.filter(m => m.provider === provider);
        const action = available[provider]
          ? <button type="button" className="button secondary small" onClick={() => setConnecting(provider)}>{own.length ? 'Add another' : 'Connect'}</button>
          : <Badge>Not set up yet</Badge>;
        return <ProviderRow key={provider} provider={provider} status={action}>
          {own.map(box => <span key={box.id} className="mail-box">
            <span className="mail-box-address" title={box.sender}>{box.sender}</span>
            <small>{box.ready ? 'Ready · since ' + formatDate(box.connected_at.slice(0, 10), 'short') : 'Needs reconnecting'}</small>
            <button type="button" className="link-button" onClick={() => setRemoving(box)} aria-label={'Disconnect ' + box.sender}>Disconnect</button>
          </span>)}
        </ProviderRow>;
      })}
    </ProviderList>
    <p className="fine-print">Vayad asks only for permission to send. Live sending stays off until provider review is complete.</p>
    {connecting && <ConnectMailDialog provider={connecting} member={member} onClose={() => setConnecting(null)}/>}
    {removing && <DisconnectDialog member={member} mailbox={removing} onClose={() => setRemoving(null)}
      onDone={text => { setRemoving(null); setNotice({tone: 'positive', text}); reload(); }}/>}
  </div>;
}

function ProviderList({busy = false, children}: {busy?: boolean; children: ReactNode}) {
  return <ul className="card grouped mail-providers" aria-busy={busy}>{children}</ul>;
}

function ProviderRow({provider, status, children}: {provider: MailProvider; status: ReactNode; children?: ReactNode}) {
  return <li className="grouped-row mail-provider">
    <ProviderMark provider={provider} className="grouped-icon"/>
    <span className="grouped-label"><strong>{PROVIDER_NAME[provider]}</strong><small>Email reminders</small></span>
    <span className="mail-provider-action">{status}</span>
    {children && <span className="mail-boxes">{children}</span>}
  </li>;
}

/** Finishes a connection the provider just returned from, exactly once. */
function useReturnedConnection(owner: string, list: Membership[], ready: boolean, notify: (n: Notice) => void, reload: () => void) {
  const started = useRef(false);
  useEffect(() => {
    if (!ready || started.current || !peekMailReturn()) return undefined;
    started.current = true;
    const back = takeMailReturn();
    if (!back) return undefined;
    const name = PROVIDER_NAME[back.provider];
    if (back.kind !== 'code') { notify({tone: 'danger', text: RETURN_TEXT[back.kind]}); return undefined; }
    const member = list.find(w => w.id === back.workspace);
    if (!member || back.owner !== owner) { notify({tone: 'danger', text: RETURN_TEXT.stale}); return undefined; }
    // Not aborted on unmount: the server consumes the one-time state, so the answer must be kept.
    notify({tone: 'positive', text: `Finishing your ${name} connection…`});
    completeMailbox(member, back.provider, back.code, back.state, new AbortController().signal)
      .then(box => { notify({tone: 'positive', text: `${name} connected · ${box.sender}`}); reload(); })
      .catch(e => notify({tone: 'danger', text: mailError(e)}));
    return undefined;
  }, [owner, list, ready, notify, reload]);
}

function DisconnectDialog({member, mailbox, onClose, onDone}: {member: Membership; mailbox: Mailbox; onClose: () => void; onDone: (text: string) => void}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function confirm() {
    setBusy(true);
    setError('');
    try {
      await disconnectMailbox(member, mailbox.id, new AbortController().signal);
      onDone(`${mailbox.sender} disconnected.`);
    } catch (e) { setError(mailError(e)); setBusy(false); }
  }
  return <Dialog open size="sm" busy={busy} onClose={onClose} title={`Disconnect ${mailbox.sender}?`}
    description="Vayad deletes its stored access to this mailbox. Workflows using it stop sending until you choose another sender.">
    <p className="fine-print">To remove Vayad completely, also remove it from your {mailbox.provider === 'gmail' ? 'Google' : 'Microsoft'} account’s connected apps.</p>
    {error && <p className="mail-error" role="alert">{error}</p>}
    <div className="button-row stretch">
      <button type="button" className="button secondary" data-autofocus disabled={busy} onClick={onClose}>Keep connected</button>
      <button type="button" className="button danger" disabled={busy} onClick={() => void confirm()}>{busy ? 'Disconnecting…' : 'Disconnect'}</button>
    </div>
  </Dialog>;
}
