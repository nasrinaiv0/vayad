import {useState} from 'react';
import {Dialog} from '../../components/ui/Dialog';
import {formatDate} from '../../lib/format';
import {disconnectMailbox, MAILBOX_NAME, mailboxError, usesSignIn, type Mailbox, type MailboxList, type OAuthProvider} from './mailboxApi';

const APPS: Record<OAuthProvider, {name: string; url: string}> = {
  gmail: {name: 'Google Account', url: 'https://myaccount.google.com/connections'},
  outlook: {name: 'Microsoft account', url: 'https://account.live.com/consent/Manage'},
};

/** One connected mailbox. Disconnecting asks first; connecting again is offered only when it can work. */
export function MailboxDialog({owner, mailbox, onClose, onAgain, onRemoved}: {
  owner: string; mailbox: Mailbox; onClose: () => void; onAgain?: (() => void) | undefined; onRemoved: (left: MailboxList) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [left, setLeft] = useState<MailboxList | null>(null);
  const {provider} = mailbox;
  const signIn = usesSignIn(provider);

  async function remove() {
    setBusy(true);
    setError('');
    try {
      const result = await disconnectMailbox(owner, mailbox.id);
      if (result.withdrawn || !signIn) onRemoved(result);
      else { setLeft(result); setBusy(false); }
    } catch (caught) { setError(mailboxError(caught)); setBusy(false); }
  }

  if (left && signIn) return <Dialog key="last-step" open size="sm" onClose={() => onRemoved(left)} title="One step is left"
    description={`Vayad deleted its access to ${mailbox.address}. Your ${APPS[provider].name} can still list Vayad, so remove it there too.`}>
    {provider === 'gmail' && <p className="fine-print">That also ends it for any other Vayad account that uses this mailbox.</p>}
    <div className="button-row stretch">
      <button type="button" className="button secondary" onClick={() => onRemoved(left)}>Done</button>
      <a className="button primary" data-autofocus href={APPS[provider].url} target="_blank" rel="noopener noreferrer">Open {APPS[provider].name}</a>
    </div>
  </Dialog>;

  if (confirming) return <Dialog open size="sm" busy={busy} onClose={onClose} title={`Disconnect ${mailbox.address}?`}
    description={`Vayad deletes the stored ${signIn ? 'access' : 'app password'} and can’t send from this address any more.`}>
    <p className="fine-print">{provider === 'gmail' ? 'Vayad also asks Google to end its access.' : signIn ? 'After that, you can remove Vayad in your Microsoft account.'
      : 'Also delete the app password in your mail account.'}</p>
    {error && <p className="mail-error" role="alert">{error}</p>}
    <div className="button-row stretch">
      <button type="button" className="button secondary" data-autofocus disabled={busy} onClick={() => setConfirming(false)}>Keep</button>
      <button type="button" className="button danger" disabled={busy} onClick={() => void remove()}>{busy ? 'Disconnecting…' : 'Disconnect'}</button>
    </div>
  </Dialog>;

  return <Dialog open size="sm" onClose={onClose} title={mailbox.address}>
    <dl className="facts mail-facts">
      <div><dt>Mailbox</dt><dd>{MAILBOX_NAME[provider]}</dd></div>
      <div><dt>Status</dt><dd>{mailbox.ready ? 'Ready to send' : 'Your mail provider refused Vayad’s access'}</dd></div>
      <div><dt>Follow-ups</dt><dd>{mailbox.reads_version ? 'On. Reads clients’ emails before a reminder' : 'Off. Vayad only sends'}</dd></div>
      <div><dt>Connected</dt><dd>{formatDate(mailbox.connected_at.slice(0, 10))}</dd></div>
    </dl>
    <div className="button-row stretch">
      <button type="button" className={'button ' + (mailbox.ready || !onAgain ? 'danger' : 'secondary')} onClick={() => setConfirming(true)}>Disconnect</button>
      {!mailbox.ready && onAgain && <button type="button" className="button primary" data-autofocus onClick={onAgain}>Connect again</button>}
    </div>
  </Dialog>;
}
