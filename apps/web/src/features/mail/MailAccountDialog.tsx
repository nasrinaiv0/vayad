import {useState} from 'react';
import {Dialog} from '../../components/ui/Dialog';
import {formatDate} from '../../lib/format';
import type {Membership} from '../automation/collection';
import {disconnectMailbox, mailError, PROVIDER_HOST, PROVIDER_NAME, type Mailbox} from './mailApi';

/**
 * One connected mailbox: its details, Reconnect (fresh consent, same account) and Disconnect,
 * which asks for confirmation in place before anything is removed.
 */
export function MailAccountDialog({member, mailbox, onClose, onReconnect, onRemoved}: {
  member: Membership; mailbox: Mailbox; onClose: () => void; onReconnect: () => void; onRemoved: (text: string) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const host = PROVIDER_HOST[mailbox.provider];

  async function remove() {
    setBusy(true);
    setError('');
    try {
      await disconnectMailbox(member, mailbox.id, new AbortController().signal);
      onRemoved(`${mailbox.sender} disconnected.`);
    } catch (e) { setError(mailError(e)); setBusy(false); }
  }

  if (confirming) {
    return <Dialog open size="sm" busy={busy} onClose={onClose} title={`Disconnect ${mailbox.sender}?`}
      description="Vayad deletes its stored access to this mailbox. Workflows using it stop sending until you choose another sender.">
      <p className="fine-print">To remove Vayad completely, also remove it from your {host} account’s connected apps.</p>
      {error && <p className="mail-error" role="alert">{error}</p>}
      <div className="button-row stretch">
        <button type="button" className="button secondary" data-autofocus disabled={busy} onClick={() => setConfirming(false)}>Keep connected</button>
        <button type="button" className="button danger" disabled={busy} onClick={() => void remove()}>{busy ? 'Disconnecting…' : 'Disconnect'}</button>
      </div>
    </Dialog>;
  }

  return <Dialog open size="sm" onClose={onClose} title={mailbox.sender} description={PROVIDER_NAME[mailbox.provider] + ' account'}>
    <dl className="facts mail-facts">
      <div><dt>Status</dt><dd>{mailbox.ready ? 'Ready' : 'Needs reconnecting'}</dd></div>
      <div><dt>Connected</dt><dd>{formatDate(mailbox.connected_at.slice(0, 10))}</dd></div>
      <div><dt>Workspace</dt><dd>{member.name}</dd></div>
      <div><dt>Permission</dt><dd>Send only</dd></div>
    </dl>
    <p className="fine-print">Reconnecting asks {host} again and replaces the stored access for this same address.</p>
    <div className="button-row stretch">
      <button type="button" className="button secondary" data-autofocus onClick={onReconnect}>Reconnect</button>
      <button type="button" className="button danger" onClick={() => setConfirming(true)}>Disconnect</button>
    </div>
  </Dialog>;
}
