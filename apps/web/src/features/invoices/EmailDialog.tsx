import {useId, useState, type FormEvent} from 'react';
import {Mail} from 'lucide-react';
import {Dialog} from '../../components/ui/Dialog';
import {DispatchMark} from '../../components/ui/DispatchMark';
import {Icon} from '../../components/ui/primitives';
import type {Draft} from '../../lib/draft';
import type {SnapshotFields} from '../../lib/snapshotFields';
import {isAddress} from '../../lib/emailAddress';
import {useWorkspaceData} from '../../lib/workspace';
import {useMailboxes} from '../mailboxes/mailboxApi';
import {StartFollowUp} from '../followUps/StartFollowUp';
import {useDraftEmail, usePictures, type SendNumber} from './useDraftEmail';

const MAX_MESSAGE = 1000;
const NO_PAGES: readonly string[] = [];

/** The pages exactly as they appear in the email, on a page-shaped placeholder until they are ready. */
function ClientView({pages}: {pages: readonly string[]}) {
  const urls = usePictures(pages);
  return <section className="email-pages" aria-label="What your client sees">
    {urls.length === 0 ? <span className="skeleton email-page" aria-hidden="true"/>
      : urls.map((url, i) => <img key={url} className="email-page" src={url} alt={`Page ${i + 1} of ${urls.length} as your client sees it`}/>)}
  </section>;
}

interface Sender { id: string | null; label: string }
const VAYAD: Sender = {id: null, label: 'Vayad'};
type Senders = {status: 'loading'} | {status: 'error'; message: string; retry: () => void} | {status: 'ready'; list: readonly [Sender, ...Sender[]]; missing: boolean} | {status: 'none'};

/** Where this email can come from: the person's working mailboxes first, then Vayad's own address. */
function useSenders(): Senders {
  const {owner, capabilities} = useWorkspaceData();
  const own = capabilities?.mailboxes_configured === true;
  const {state, reload} = useMailboxes(own && owner ? owner : null);
  const vayad = capabilities?.invoice_email_configured ? [VAYAD] : [];
  if (own && state.status === 'loading') return {status: 'loading'};
  if (own && state.status === 'error' && !vayad.length) return {...state, retry: reload};
  const boxes = own && state.status === 'ready' ? state.data.items.filter(box => box.ready).map(box => ({id: box.id, label: box.address})) : [];
  const [first, ...rest] = [...boxes, ...vayad];
  return first ? {status: 'ready', list: [first, ...rest], missing: own && state.status === 'error'} : {status: 'none'};
}

/** One confirmed email to one client, with the PDF attached. Vayad reports acceptance, never delivery. */
export function EmailDialog({draft, fields, number, assertDocument, onBack, onClose, onSent, onConnect}: {
  draft: Draft; fields: SnapshotFields; number: SendNumber; assertDocument: () => void; onClose: () => void; onSent: () => void; onConnect: () => void;
  /** Back to the list of apps, when the sheet was opened from there. */
  onBack?: (() => void) | undefined;
}) {
  const form = useId();
  const senders = useSenders();
  const [chosen, setChosen] = useState<string | null>();
  const choices = senders.status === 'ready' ? senders.list : [];
  const from = choices.find(sender => sender.id === chosen) ?? choices[0];
  const {preview, delivery, send, retryPreview} = useDraftEmail({draft, fields, from: from?.id, number, assertDocument});
  const [to, setTo] = useState(fields.customer?.email ?? '');
  const [message, setMessage] = useState('');
  const [wrongAddress, setWrongAddress] = useState(false);
  const [following, setFollowing] = useState(false);
  const {owner, capabilities} = useWorkspaceData();
  const sending = delivery.status === 'sending';

  function submit(event: FormEvent) {
    event.preventDefault();
    const address = to.trim();
    setWrongAddress(!isAddress(address));
    if (isAddress(address)) void send(address, message.trim());
  }

  if (delivery.status === 'accepted' && following && owner) return <StartFollowUp owner={owner} email={delivery.request} clientName={fields.customer?.name ?? draft.clientName} onClose={onSent}/>;
  const canFollow = !!from?.id && capabilities?.follow_ups_configured === true;
  if (delivery.status === 'accepted') return <Dialog open onClose={onSent} title="Email sent" size="sm"
    footer={canFollow ? <div className="button-row stretch">
      <button type="button" className="button secondary" onClick={onSent}>Done</button>
      <button type="button" className="button primary" data-autofocus onClick={() => setFollowing(true)}>Follow up</button></div>
      : <button type="button" className="button primary block" data-autofocus onClick={onSent}>Done</button>}>
    <p role="status" className="draft-save-state email-sent"><DispatchMark mode="flight"/>
      <span>Your email to <strong>{delivery.to}</strong> is on its way{from?.id ? ` from ${from.label}` : ''}, with the PDF attached.</span></p>
    <p className="fine-print">Vayad can’t see whether it was delivered or opened. If your client doesn’t get it, check the address and their spam folder.</p>
  </Dialog>;

  if (senders.status === 'none') return <Dialog open onClose={onClose} onBack={onBack} title="Email to client" size="sm"
    description="Connect the mailbox you use for work. Your client gets the invoice from your own address."
    footer={<button type="button" className="button primary block" data-autofocus onClick={onConnect}>Connect a mailbox</button>}><></></Dialog>;

  const problem = senders.status === 'error' ? senders : preview.status === 'error' ? {message: preview.message, retry: retryPreview} : null;
  return <Dialog open onClose={onClose} onBack={onBack} title="Email to client" size="sm" busy={sending}
    footer={preview.status === 'ready' && <>
      {(delivery.status === 'error' || delivery.status === 'unconfirmed') && <p role="alert" className="inline-error">{delivery.message}</p>}
      <button type="submit" form={form} className="button primary block" disabled={sending}>
        {sending ? <DispatchMark mode="plane"/> : <Icon as={Mail} size={18}/>}{sending ? 'Sending…' : delivery.status === 'unconfirmed' ? 'Send again' : 'Send email'}</button></>}>
    <form id={form} className="form-stack" onSubmit={submit} noValidate>
      {choices.length > 1 && <label className="field"><span className="field-label">From</span>
        <select value={from?.id ?? ''} disabled={sending} onChange={event => setChosen(event.target.value || null)}>
          {choices.map(sender => <option key={sender.id ?? ''} value={sender.id ?? ''}>{sender.label}</option>)}</select></label>}
      <label className="field"><span className="field-label">To</span>
        <input type="email" inputMode="email" autoCapitalize="none" spellCheck={false} autoComplete="off" maxLength={254} placeholder="client@example.com"
          value={to} readOnly={sending} aria-invalid={wrongAddress} aria-describedby={wrongAddress ? form + 'to' : undefined}
          onChange={event => { setTo(event.target.value); setWrongAddress(false); }}/></label>
      {wrongAddress && <p id={form + 'to'} role="alert" className="field-error">Enter one email address, such as client@example.com.</p>}
      <label className="field"><span className="field-label">Message (optional)</span>
        <textarea rows={4} maxLength={MAX_MESSAGE} value={message} readOnly={sending} onChange={event => setMessage(event.target.value)}/></label>
    </form>
    {senders.status === 'ready' && senders.missing && <p className="fine-print">Vayad couldn’t load your mailboxes, so this email goes from Vayad.</p>}
    {problem ? <div className="email-unready"><p role="alert" className="inline-error">{problem.message}</p>
        <button type="button" className="button secondary" onClick={problem.retry}>Try again</button></div>
      : <dl className="facts email-facts" aria-busy={preview.status === 'loading'}>
        {([[choices.length > 1 ? 'Sender name' : 'From', 'sender'], ['Replies go to', 'reply_to'], ['Subject', 'subject'], ['Attached', 'attachment']] as const).map(([label, key]) =>
          <div key={key}><dt>{label}</dt><dd>{preview.status !== 'ready' ? <span className="skeleton email-pending" aria-hidden="true"/>
            : key === 'sender' ? <><span>{preview.envelope.sender}</span>{choices.length > 1 && from?.id ? null : <> <span className="email-address">{preview.envelope.address}</span></>}</> : preview.envelope[key]}</dd></div>)}
      </dl>}
    {!problem && <ClientView pages={preview.status === 'ready' ? preview.envelope.pages : NO_PAGES}/>}
    <p className="fine-print">Your client sees this in the email and gets the same pages as a PDF. It says this is a draft estimate, not a tax invoice.</p>
  </Dialog>;
}
