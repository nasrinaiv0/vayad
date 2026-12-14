import {useEffect, useRef} from 'react';
import {ChevronRight} from 'lucide-react';
import {Icon} from '../../components/ui/primitives';
import type {Route} from '../../lib/router';
import {ProviderMark} from './MailConnect';
import {MAIL_PROVIDERS, PROVIDER_NAME, type MailProvider, type Mailboxes} from './mailApi';
import {useMailboxes, useMailWorkspace, type Load} from './mailHooks';
import {peekMailReturn} from './mailReturn';
import './mail.css';

export const providerSection = (provider: MailProvider) => 'email-' + provider;

/** What a row says under the provider name. `null` means signed out; 'none' means no business workspace. */
type Status = Load<Mailboxes> | 'none' | null;

function summary(provider: MailProvider, available: boolean, state: Status): string {
  if (!available) return 'Not set up yet';
  if (state === null) return 'Sign in to connect';
  if (state === 'none') return 'Needs a business workspace';
  if (state.status !== 'ready') return 'Email reminders';
  const count = state.data.items.filter(box => box.provider === provider).length;
  return count === 0 ? 'Not connected' : count === 1 ? '1 account' : count + ' accounts';
}

/** Settings › Connected Accounts › Email: one row per provider, each opening its own page. */
export function MailProviderList({owner, available, onOpen}: {
  owner: string | null; available: Record<MailProvider, boolean>; onOpen: (route: Route) => void;
}) {
  // A provider that just sent the browser back finishes on its own page.
  const redirected = useRef(false);
  useEffect(() => {
    const back = peekMailReturn();
    if (!back || redirected.current) return;
    redirected.current = true;
    onOpen({view: 'settings', section: providerSection(back.provider)});
  }, [onOpen]);
  return owner ? <SignedIn owner={owner} available={available} onOpen={onOpen}/> : <Rows available={available} state={null} onOpen={onOpen}/>;
}

function SignedIn({owner, available, onOpen}: {owner: string; available: Record<MailProvider, boolean>; onOpen: (route: Route) => void}) {
  const {workspaces, member} = useMailWorkspace(owner);
  const {state} = useMailboxes(Object.values(available).some(Boolean) ? member : undefined);
  const status: Status = member ? state : workspaces.status === 'ready' ? 'none' : {status: 'loading'};
  return <Rows available={available} state={status} onOpen={onOpen}/>;
}

function Rows({available, state, onOpen}: {available: Record<MailProvider, boolean>; state: Status; onOpen: (route: Route) => void}) {
  return <ul className="card grouped mail-list">{MAIL_PROVIDERS.map(provider => <li key={provider} className="grouped-row-wrap">
    <button type="button" className="grouped-row" onClick={() => onOpen({view: 'settings', section: providerSection(provider)})}>
      <ProviderMark provider={provider} className="grouped-icon mail-tile"/>
      <span className="grouped-label">{PROVIDER_NAME[provider]}<small>{summary(provider, available[provider], state)}</small></span>
      <Icon as={ChevronRight} size={18}/>
    </button>
  </li>)}</ul>;
}
