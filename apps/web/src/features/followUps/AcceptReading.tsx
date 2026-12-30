import {useId, useState, type FormEvent} from 'react';
import {Check, X} from 'lucide-react';
import {Dialog} from '../../components/ui/Dialog';
import {Icon, SwitchRow} from '../../components/ui/primitives';
import {FOLLOW_UPS, rememberPending} from '../mail/mailReturn';
import {MailboxMark} from '../mailboxes/ConnectMailboxDialog';
import {authorizeMailbox, HOST, MAILBOX_NAME, mailboxError, usesSignIn, type Mailbox, type MailboxProvider} from '../mailboxes/mailboxApi';
import {acceptReading} from './followUps';

const WILL = ['Send the reminders you turn on, from your address', 'Read that client’s emails just before each reminder',
  'Pause if they say they paid, ask a question or disagree', 'Remind them every 7 days if they ask for more time'];
const WONT = ['Look at emails from anyone else', 'Keep what an email says, or give it to an AI', 'Change or delete your mail'];
const company = (provider: MailboxProvider) => provider === 'gmail' ? 'Google' : provider === 'outlook' ? 'Microsoft' : null;

/**
 * The page a person reads and accepts before Vayad may look for a client's emails. The service records its version,
 * so a change here needs a new VERSION in follow_ups.py. A mailbox with an app password already exists; `box` names it.
 */
export function AcceptReading({owner, provider, box, version, onBack, onClose, onAccepted}: {
  owner: string; provider: MailboxProvider; box?: Mailbox | undefined; version: string; onBack?: (() => void) | undefined; onClose: () => void; onAccepted: (box: Mailbox) => void;
}) {
  const id = useId();
  const [agreed, setAgreed] = useState(false);
  const [host, setHost] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const at = company(provider);
  const other = provider === 'other';

  async function accept(event: FormEvent) {
    event.preventDefault();
    if (!agreed || busy) return;
    const incoming = host.trim().toLowerCase();
    if (other && !HOST.test(incoming)) { setError('Enter the server’s name, such as imap.example.com.'); return; }
    setBusy(true);
    setError('');
    try {
      if (usesSignIn(provider)) {
        const {authorization_url: url} = await authorizeMailbox(owner, provider, new AbortController().signal, version);
        if (rememberPending(provider, FOLLOW_UPS, owner)) { window.location.assign(url); return; }
        setError('This browser blocked temporary storage, so Vayad can’t finish connecting. Allow site storage and try again.');
      } else if (box) {
        onAccepted(await acceptReading(owner, box.id, version, other ? incoming : undefined));
        return;
      }
    } catch (caught) { setError(mailboxError(caught)); }
    setBusy(false);
  }

  return <Dialog open size="sm" title="Let Vayad follow up for you" busy={busy} onBack={onBack} onClose={onClose}
    footer={<>{error && <p role="alert" className="inline-error">{error}</p>}
      <button type="submit" form={id} className="button primary block" disabled={!agreed || busy}>
        {busy ? (at ? 'Opening…' : 'Checking…') : at ? 'Continue to ' + at : 'Turn on follow-ups'}</button></>}>
    <form id={id} className="accept-reading" onSubmit={event => void accept(event)} noValidate>
      <p className="accept-mailbox"><MailboxMark provider={provider}/><span>{box?.address ?? MAILBOX_NAME[provider]}</span></p>
      <h3>Vayad will</h3>
      <ul className="accept-list will">{WILL.map(text => <li key={text}><Icon as={Check} size={17}/><span>{text}</span></li>)}</ul>
      <h3>Vayad won’t</h3>
      <ul className="accept-list">{WONT.map(text => <li key={text}><Icon as={X} size={17}/><span>{text}</span></li>)}</ul>
      <h3>Before you agree</h3>
      <ul className="accept-notes">
        <li>{at ? `${at} will describe this as access to read your mailbox. It has no “clients only” choice, so Vayad sets that limit itself.`
          : 'This password can open your whole mailbox. There is no “clients only” choice, so Vayad sets that limit itself.'}</li>
        <li>Reminders go out without asking you again. Check the client, amount and dates first.</li>
        <li>Vayad can misread an email and can’t check your bank. Record payments or turn off reminders when you’re paid.</li>
        <li>Emails from a different address are missed.</li>
        <li>You’re responsible for what is sent in your name.</li>
      </ul>
      {other && <label className="field"><span className="field-label">Incoming mail server</span>
        <input type="text" inputMode="url" autoCapitalize="none" spellCheck={false} autoComplete="off" maxLength={253} placeholder="imap.example.com"
          value={host} readOnly={busy} onChange={event => setHost(event.target.value)}/></label>}
      <SwitchRow label="I understand. Vayad may read this client mail and send reminders for me." checked={agreed} disabled={busy} onChange={setAgreed}/>
    </form>
  </Dialog>;
}
