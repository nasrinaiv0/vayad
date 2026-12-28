import {useLayoutEffect, useRef, useState} from 'react';
import {Dialog} from '../../components/ui/Dialog';
import {ApiError} from '../../lib/api';
import {formatDate, formatDecimal, groupDecimal} from '../../lib/format';
import {navigate} from '../../lib/router';
import {useKeyboardInset} from '../../lib/useKeyboardInset';
import {android} from '../../utils/android';
import {androidPDF, browserDownload, saveOnAndroid} from '../invoices/draftPdf';
import {GuestFields, emptyInvoice, ready} from './GuestFields';
import {GuestStorageError, useGuestSpent} from './guestAllowance';
import {makeGuestPdf, reviewGuest, type GuestInvoice, type GuestReview} from './guestInvoice';
import './guest.css';

function failure(error: unknown, reviewing: boolean) {
  if (error instanceof GuestStorageError) return 'Allow browser storage on this device to download your guest PDF.';
  if (error instanceof ApiError) {
    if (error.status === 422) return 'Check the dates, amounts and currency, then try again.';
    if (error.status === 429) return 'Please wait a minute and try again.';
  }
  return reviewing ? 'Couldn’t check your invoice. Check your connection and try again.'
    : 'Couldn’t get the PDF. Check your connection and retry this invoice.';
}

/** No workspace, device records or saved form. Closing the sheet discards the invoice and any file. */
export default function GuestInvoiceSheet({onClose}: {onClose: () => void}) {
  // Browser Back can win while the form's module is still loading.
  const [entered] = useState(() => history.state?.vayadGuest === 'form');
  useKeyboardInset();
  const [invoice, setInvoice] = useState(emptyInvoice);
  const [review, setReview] = useState<GuestReview>();
  const [file, setFile] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [offered, setOffered] = useState(false);
  const spent = useGuestSpent();
  const usedElsewhere = spent && !file && !busy;
  const canEdit = review && !file && !usedElsewhere;
  const request = useRef<AbortController | null>(null);
  const summary = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => () => request.current?.abort(), []);
  useLayoutEffect(() => { summary.current?.focus(); }, [review]);

  // History contains just the two step names. Reload and Forward can never recover form values.
  useLayoutEffect(() => {
    if (!entered) {
      onClose();
      return;
    }
    function popped() {
      if (history.state?.vayadGuest === 'form' && review) {
        if (busy) {
          // Generating the PDF can already have used the allowance. Stay for the result.
          history.pushState({vayadGuest:'review'}, '');
          return;
        }
        if (canEdit) {
          setReview(undefined);
          setError('');
          return;
        }
        history.back();
      }
      request.current?.abort();
      onClose();
    }
    window.addEventListener('popstate', popped);
    return () => window.removeEventListener('popstate', popped);
  }, [busy, canEdit, entered, review, onClose]);

  function leave(signIn = false) {
    request.current?.abort();
    if (signIn) window.addEventListener('popstate', () => navigate({view:'signin'}), {once:true});
    history.go(review ? -2 : -1);
  }

  async function advance() {
    if (request.current || usedElsewhere) return;
    const controller = new AbortController();
    request.current = controller;
    const {signal} = controller;
    setBusy(true);
    setError('');
    setStatus('');
    let pdf = file;
    try {
      if (!review) {
        const input = {...invoice, sender:invoice.sender.trim(), client:invoice.client.trim(), number:invoice.number.trim(),
          tax_percent:invoice.tax_percent || '0', items:invoice.items.map(item=>({...item, description:item.description.trim()}))};
        const checked = await reviewGuest(input, signal);
        signal.throwIfAborted();
        history.pushState({vayadGuest:'review'}, '');
        setInvoice(input);
        setReview(checked);
        return;
      }
      const bridge = androidPDF();
      if (android ? !bridge : !('download' in HTMLAnchorElement.prototype)) {
        setError('This device can’t save a PDF right now. Try an updated browser or app.');
        return;
      }
      pdf ??= await makeGuestPdf(invoice, signal);
      signal.throwIfAborted();
      setFile(pdf);
      if (bridge) {
        const saved = await saveOnAndroid(bridge, pdf, signal, () => signal.throwIfAborted());
        signal.throwIfAborted();
        if (!saved) {
          setStatus('Choose a folder to save your PDF.');
          return;
        }
        setStatus('PDF saved');
      } else {
        browserDownload(pdf);
        setStatus('Download started');
      }
      setOffered(true);
    } catch (cause) {
      if (!signal.aborted) setError(pdf ? 'Couldn’t save the PDF. Try saving it again.' : failure(cause, !review));
    } finally {
      request.current = null;
      if (!signal.aborted) setBusy(false);
    }
  }

  if (!entered) return null;
  const action = !review ? 'Review invoice' : offered ? 'Save another copy' : 'Download PDF';
  return <Dialog open title="Guest invoice" size="lg" onClose={() => leave()} busy={busy && !!review}
    onBack={canEdit ? () => history.back() : undefined}
    footer={<div className="guest-footer">
      {error && !usedElsewhere && <p className="field-error" role="alert">{error}</p>}
      {status && <p role="status">{status}</p>}
      <div className="button-row stretch">
        {canEdit && <button type="button" className="button secondary" disabled={busy} onClick={() => history.back()}>Edit invoice</button>}
        {!usedElsewhere && <button type="button" className={'button ' + (offered ? 'secondary' : 'primary')}
          disabled={busy || !ready(invoice)} onClick={() => void advance()}>
          {busy ? review ? 'Preparing PDF…' : 'Checking invoice…' : action}
        </button>}
        {(usedElsewhere || offered) && <button type="button" className="button primary" disabled={busy} onClick={() => leave(true)}>Sign in</button>}
      </div>
    </div>}>
    {usedElsewhere ? <p role="status">You’ve used your guest PDF. Sign in to make another invoice.</p>
      : review ? <>
        <h3 className="guest-heading" ref={summary} tabIndex={-1}>{file ? 'Your Standard PDF' : 'Check your invoice'}</h3>
        <p className="sheet-description">{file ? 'Save your PDF before closing. You can only save another copy while this window is open.'
          : 'Download uses your one Standard PDF.'}</p>
        <Review invoice={invoice} review={review}/>
      </> : <>
        <p className="sheet-description">Vayad calculates totals online when you review. This invoice won’t be saved to an account.</p>
        <GuestFields invoice={invoice} change={next => {setError(''); setInvoice(next);}} busy={busy}/>
      </>}
  </Dialog>;
}

function Review({invoice, review}: {invoice: GuestInvoice; review: GuestReview}) {
  const {currency, items} = invoice;
  const {totals} = review;
  const money = (amount: string) => formatDecimal(currency,amount);
  return <div className="guest-review">
    <dl>
      <div><dt>Invoice number</dt><dd dir="auto">{invoice.number}</dd></div>
      <div><dt>From</dt><dd dir="auto">{invoice.sender}</dd></div>
      <div><dt>To</dt><dd dir="auto">{invoice.client}</dd></div>
      <div><dt>Issued</dt><dd>{formatDate(invoice.issue_date)}</dd></div>
      <div><dt>Due</dt><dd>{formatDate(review.due_date)}</dd></div>
    </dl>
    <ol>
      {items.map((item,i) => <li key={i}>
        <strong dir="auto">{item.description}</strong>
        <div><span>{groupDecimal(item.quantity)} × {money(item.unit_price)}</span>
          <span className="amount">{money(totals.lines[i]!.net)}</span></div>
      </li>)}
    </ol>
    <dl>
      <div><dt>Subtotal</dt><dd>{money(totals.subtotal)}</dd></div>
      <div><dt>Tax ({groupDecimal(invoice.tax_percent)}%)</dt><dd>{money(totals.tax_total)}</dd></div>
      <div className="guest-total"><dt>Total due · {currency}</dt><dd>{money(totals.total)}</dd></div>
    </dl>
  </div>;
}
