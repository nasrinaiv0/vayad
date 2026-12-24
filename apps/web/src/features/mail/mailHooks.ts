import {useCallback, useEffect, useRef, useState} from 'react';
import {memberships, type Membership} from '../automation/collection';
import {completeMailbox, listMailboxes, mailError, PROVIDER_NAME, type MailProvider, type Mailboxes} from './mailApi';
import {peekMailReturn, takeMailReturn} from './mailReturn';

export type Load<T> = {status: 'loading'} | {status: 'error'; message: string} | {status: 'ready'; data: T};
export type Notice = {tone: 'positive' | 'danger'; text: string} | null;

const WORKSPACE_KEY = 'vayad.mail.workspace';
export const RETURN_TEXT = {
  denied: 'The connection was cancelled on the provider’s page. Nothing was connected.',
  failed: 'The provider couldn’t complete the connection. Try again.',
  stale: 'That connection link expired or was opened in another tab. Start again.',
} as const;

function rememberedWorkspace(owner: string): string {
  const back = peekMailReturn();
  if (back?.kind === 'code' && back.owner === owner) return back.workspace;
  try { return sessionStorage.getItem(WORKSPACE_KEY) ?? ''; } catch { return ''; }
}

/**
 * Business workspaces this account can manage, and the one email settings are showing. The choice
 * is kept for this tab so the provider list and the provider page agree.
 */
export function useMailWorkspace(owner: string) {
  const [workspaces, setWorkspaces] = useState<Load<Membership[]>>({status: 'loading'});
  const [chosen, setChosen] = useState(() => rememberedWorkspace(owner));
  useEffect(() => {
    const controller = new AbortController();
    memberships(owner, controller.signal)
      .then(rows => { if (!controller.signal.aborted) setWorkspaces({status: 'ready', data: rows.filter(r => r.manage)}); })
      .catch(e => { if (!controller.signal.aborted) setWorkspaces({status: 'error', message: mailError(e)}); });
    return () => controller.abort();
  }, [owner]);
  const list = workspaces.status === 'ready' ? workspaces.data : [];
  const member = list.find(w => w.id === chosen) ?? list[0];
  const choose = useCallback((id: string) => {
    setChosen(id);
    try { sessionStorage.setItem(WORKSPACE_KEY, id); } catch { /* the in-memory choice still applies */ }
  }, []);
  return {workspaces, list, member, choose};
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

/** Finishes, exactly once, a connection the provider just sent the browser back from. */
export function useReturnedConnection(provider: MailProvider, owner: string, list: Membership[], ready: boolean,
  notify: (n: Notice) => void, reload: () => void) {
  const started = useRef(false);
  useEffect(() => {
    if (!ready || started.current || peekMailReturn()?.provider !== provider) return;
    started.current = true;
    const back = takeMailReturn();
    if (!back) return;
    const name = PROVIDER_NAME[back.provider];
    if (back.kind !== 'code') { notify({tone: 'danger', text: RETURN_TEXT[back.kind]}); return; }
    const member = list.find(w => w.id === back.workspace);
    if (!member || back.owner !== owner) { notify({tone: 'danger', text: RETURN_TEXT.stale}); return; }
    // Not aborted on unmount: the server consumes the one-time state, so its answer must be kept.
    notify({tone: 'positive', text: `Finishing your ${name} connection…`});
    completeMailbox(member, back.provider, back.code, back.state, new AbortController().signal)
      .then(box => { notify({tone: 'positive', text: `${name} connected · ${box.sender}`}); reload(); })
      .catch(e => notify({tone: 'danger', text: mailError(e)}));
  }, [provider, owner, list, ready, notify, reload]);
}
