import {useId, useState, type FormEvent} from 'react';
import {Mail} from 'lucide-react';
import {Dialog} from '../../components/ui/Dialog';
import {DispatchMark} from '../../components/ui/DispatchMark';
import {Icon} from '../../components/ui/primitives';
import type {Draft} from '../../lib/draft';
import type {SnapshotFields} from '../../lib/snapshotFields';
import {isAddress, useDraftEmail, usePictures} from './useDraftEmail';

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

/** One confirmed email to one client, with the PDF attached. Vayad reports acceptance, never delivery. */
export function EmailDialog({draft, fields, sendId, assertDocument, onClose, onSent}: {
  draft: Draft; fields: SnapshotFields; sendId: string; assertDocument: () => void; onClose: () => void; onSent: () => void;
}) {
  const form = useId();
  const {preview, delivery, send, retryPreview} = useDraftEmail({draft, fields, sendId, assertDocument});
  const [to, setTo] = useState(fields.customer?.email ?? '');
  const [message, setMessage] = useState('');
  const [wrongAddress, setWrongAddress] = useState(false);
  const sending = delivery.status === 'sending';

  function submit(event: FormEvent) {
    event.preventDefault();
    const address = to.trim();
    setWrongAddress(!isAddress(address));
    if (isAddress(address)) void send(address, message.trim());
  }

  if (delivery.status === 'accepted') return <Dialog open onClose={onSent} title="Email sent" size="sm"
    footer={<button type="button" className="button primary block" data-autofocus onClick={onSent}>Done</button>}>
    <p role="status" className="draft-save-state email-sent"><DispatchMark mode="flight"/>
      <span>Your email to <strong>{delivery.to}</strong> is on its way, with the PDF attached.</span></p>
    <p className="fine-print">Vayad can’t see whether it was delivered or opened. If your client doesn’t get it, check the address and their spam folder.</p>
  </Dialog>;

  return <Dialog open onClose={onClose} title="Email to client" size="sm" busy={sending}
    footer={preview.status === 'ready' && <>
      {delivery.status === 'error' && <p role="alert" className="inline-error">{delivery.message}</p>}
      <button type="submit" form={form} className="button primary block" disabled={sending}>
        {sending ? <DispatchMark mode="plane"/> : <Icon as={Mail} size={18}/>}{sending ? 'Sending…' : 'Send email'}</button></>}>
    <form id={form} className="form-stack" onSubmit={submit} noValidate>
      <label className="field"><span className="field-label">To</span>
        <input type="email" inputMode="email" autoCapitalize="none" spellCheck={false} autoComplete="off" maxLength={254} placeholder="client@example.com"
          value={to} readOnly={sending} aria-invalid={wrongAddress} aria-describedby={wrongAddress ? form + 'to' : undefined}
          onChange={event => { setTo(event.target.value); setWrongAddress(false); }}/></label>
      {wrongAddress && <p id={form + 'to'} role="alert" className="field-error">Enter one email address, such as client@example.com.</p>}
      <label className="field"><span className="field-label">Message (optional)</span>
        <textarea rows={4} maxLength={MAX_MESSAGE} value={message} readOnly={sending} onChange={event => setMessage(event.target.value)}/></label>
    </form>
    {preview.status === 'error' ? <div className="email-unready"><p role="alert" className="inline-error">{preview.message}</p>
        <button type="button" className="button secondary" onClick={retryPreview}>Try again</button></div>
      : <dl className="facts email-facts" aria-busy={preview.status === 'loading'}>
        {([['From', 'sender'], ['Replies go to', 'reply_to'], ['Subject', 'subject'], ['Attached', 'attachment']] as const).map(([label, key]) =>
          <div key={key}><dt>{label}</dt><dd>{preview.status === 'ready' ? preview.envelope[key] : <span className="skeleton email-pending" aria-hidden="true"/>}</dd></div>)}
      </dl>}
    {preview.status !== 'error' && <ClientView pages={preview.status === 'ready' ? preview.envelope.pages : NO_PAGES}/>}
    <p className="fine-print">Your client sees this in the email and gets the same pages as a PDF. It says this is a draft estimate, not a tax invoice.</p>
  </Dialog>;
}
