import {useEffect, useRef, useState} from 'react';
import {EyeOff, Mail, Send, Unplug} from 'lucide-react';
import {Dialog} from '../../components/ui/Dialog';
import {Icon} from '../../components/ui/primitives';
import {CHANNELS, ChannelMark} from '../intro/channels';
import type {Membership} from '../automation/collection';
import {authorizeMailbox, mailError, PROVIDER_HOST, PROVIDER_NAME, type MailProvider} from './mailApi';
import {rememberPending} from './mailReturn';
import './mail.css';

export function ProviderMark({provider, size = 28, className = ''}: {provider: MailProvider; size?: number; className?: string}) {
  const channel = CHANNELS.find(c => c.id === provider);
  return <span className={('mail-mark ' + className).trim()} aria-hidden="true">{channel ? <ChannelMark channel={channel} size={size}/> : <Icon as={Mail} size={size}/>}</span>;
}

/**
 * The consent explainer shown before leaving for Google or Microsoft: what Vayad will and won't
 * do with the mailbox, then one action that opens the provider's own sign-in page.
 */
export function ConnectMailDialog({provider, member, onClose}: {provider: MailProvider; member: Membership; onClose: () => void}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function proceed() {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError('');
    try {
      const {authorization_url: url} = await authorizeMailbox(member, provider, controller.signal);
      if (!rememberPending(provider, member.id, member.owner)) {
        setError('This browser blocked temporary storage, so Vayad can’t finish the connection. Allow site storage and try again.');
        setBusy(false);
        return;
      }
      window.location.assign(url);
    } catch (e) {
      if (controller.signal.aborted) return;
      setError(mailError(e));
      setBusy(false);
    }
  }

  const name = PROVIDER_NAME[provider];
  return <Dialog open size="sm" title={`Connect ${name}`} busy={busy} onClose={onClose}
    description={`For ${member.name}. You’ll sign in on ${PROVIDER_HOST[provider]}’s page, then come back here.`}>
    <div className="mail-connect">
      <ProviderMark provider={provider} size={36}/>
      <ul className="mail-promises">
        <li><Icon as={Send} size={17}/><span>Sends reminders from your address, only for workflows you approve.</span></li>
        <li><Icon as={EyeOff} size={17}/><span>Never reads, searches or stores your inbox.</span></li>
        <li><Icon as={Unplug} size={17}/><span>Disconnect anytime in Settings › Connected Accounts.</span></li>
      </ul>
      <p className="fine-print">Live sending stays off until Vayad completes {PROVIDER_HOST[provider]}’s app review. Connecting now gets your workspace ready.</p>
      {error && <p className="mail-error" role="alert">{error}</p>}
      <div className="button-row stretch">
        <button type="button" className="button secondary" data-autofocus disabled={busy} onClick={onClose}>Cancel</button>
        <button type="button" className="button primary" disabled={busy} onClick={() => void proceed()}>
          {busy ? 'Opening…' : `Continue to ${PROVIDER_HOST[provider]}`}
        </button>
      </div>
    </div>
  </Dialog>;
}
