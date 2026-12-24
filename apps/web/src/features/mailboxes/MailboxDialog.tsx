import {useState} from 'react';
import {Dialog} from '../../components/ui/Dialog';
import {formatDate} from '../../lib/format';
import {disconnectMailbox, MAILBOX_NAME, mailboxError, usesSignIn, type Mailbox, type MailboxList} from './mailboxApi';

/** One connected mailbox. Disconnecting asks first; connecting again is offered only when it can work. */
export function MailboxDialog({owner, mailbox, onClose, onAgain, onRemoved}: {
  owner: string; mailbox: Mailbox; onClose: () => void; onAgain?: (() => void) | undefined; onRemoved: (left: MailboxList) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const signIn = usesSignIn(mailbox.provider);

  async function remove() {
    setBusy(true);
    setError('');
    try { onRemoved(await disconnectMailbox(owner, mailbox.id)); }
    catch (caught) { setError(mailboxError(caught)); setBusy(false); }
  }

  if (confirming) return <Dialog open size="sm" busy={busy} onClose={onClose} title={`Disconnect ${mailbox.address}?`}
    description={`Vayad deletes the stored ${signIn ? 'access' : 'app password'} and can’t send from this address any more.`}>
    <p className="fine-print">{signIn ? `You can also remove Vayad in your ${mailbox.provider === 'gmail' ? 'Google' : 'Microsoft'} account’s connected apps.`
      : 'You can also delete the app password in your mail account.'}</p>
    {error && <p className="mail-error" role="alert">{error}</p>}
    <div className="button-row stretch">
      <button type="button" className="button secondary" data-autofocus disabled={busy} onClick={() => setConfirming(false)}>Keep</button>
      <button type="button" className="button danger" disabled={busy} onClick={() => void remove()}>{busy ? 'Disconnecting…' : 'Disconnect'}</button>
    </div>
  </Dialog>;

  return <Dialog open size="sm" onClose={onClose} title={mailbox.address}>
    <dl className="facts mail-facts">
      <div><dt>Mailbox</dt><dd>{MAILBOX_NAME[mailbox.provider]}</dd></div>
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
