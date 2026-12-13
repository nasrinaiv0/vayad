import {useState} from 'react';
import type {Membership} from '../automation/collection';
import {ConnectMailDialog, ProviderMark} from './MailConnect';
import {useMailboxes} from './MailAccounts';
import {MAIL_PROVIDERS, PROVIDER_NAME, type MailProvider} from './mailApi';
import './mail.css';

/**
 * Automation's nudge to connect a sender. Shown to workspace managers until a mailbox is ready;
 * a provider without deployment credentials is listed as not set up instead of a dead button.
 */
export function MailPrompt({member}: {member: Membership}) {
  const {state} = useMailboxes(member);
  const [connecting, setConnecting] = useState<MailProvider | null>(null);
  if (state.status !== 'ready') return null;
  const {items, providers} = state.data;
  const ready = items.find(box => box.ready);
  if (ready) return <p className="fine-print">Reminders will send from {ready.sender} once live sending is approved.</p>;
  const offered = providers.filter(p => p.available);
  return <section className="card panel-card mail-prompt" aria-labelledby="mail-prompt-title">
    <h3 id="mail-prompt-title">Connect an email account to send reminders</h3>
    <p>{offered.length ? 'Reminders go out from your own address, so replies come straight to you.'
      : 'Email connections aren’t set up on this deployment yet. Your workflow can still be drafted and tested.'}</p>
    {!!offered.length && <div className="mail-prompt-actions">
      {MAIL_PROVIDERS.filter(p => offered.some(o => o.id === p)).map(p => <button key={p} type="button" className="button secondary small"
        onClick={() => setConnecting(p)}><ProviderMark provider={p}/>Connect {PROVIDER_NAME[p]}</button>)}
    </div>}
    {connecting && <ConnectMailDialog provider={connecting} member={member} onClose={() => setConnecting(null)}/>}
  </section>;
}
