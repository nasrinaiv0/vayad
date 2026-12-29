import {useEffect, useState} from 'react';
import {BrandMark} from '../../components/ui/BrandMark';
import {EmptyState} from '../../components/ui/primitives';
import {ApiError, hasFields, isString, postJson, type Guard} from '../../lib/api';
import {formatDate, formatMinor} from '../../lib/format';
import {isDraftCurrency} from '../../lib/markets';
import {useApplyPreferences} from '../../lib/preferences';
import type {components} from '../../schema';
import './payDate.css';

type Invoice = components['schemas']['PortalInvoice'];
type View = 'loading' | 'closed' | 'error' | 'limited' | Invoice;
const isInvoice: Guard<Invoice> = (v): v is Invoice => hasFields(v, {
  business_name: isString, invoice_number: isString, currency: isDraftCurrency,
  outstanding_minor: n => isString(n) && /^[1-9][0-9]{0,13}$/.test(n),
  due_date: d => isString(d) && /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Date.parse(d)),
  expires_at: d => isString(d) && Number.isFinite(Date.parse(d)),
});

/** A public, read-only projection. Never load a workspace, initiate a checkout or infer settlement. */
export default function InvoiceBalance({token}: {token: string}) {
  useApplyPreferences();
  const [view, show] = useState<View>('loading');
  const [attempt, retry] = useState(0);
  useEffect(() => {
    document.title = 'Invoice balance · Vayad';
    if (!token) { show('closed'); return; }
    const controller = new AbortController();
    let timer: number | undefined;
    show('loading');
    postJson('/api/v1/payment-portal/lookup', {token}, isInvoice, controller.signal).then(invoice => {
      if (controller.signal.aborted) return;
      const expire = () => {
        const remaining = Date.parse(invoice.expires_at) - Date.now();
        if (remaining <= 0) show('closed');
        else timer = window.setTimeout(expire, Math.min(remaining, 86_400_000));
      };
      show(invoice);
      expire();
    }).catch((error: unknown) => {
      if (controller.signal.aborted) return;
      const status = error instanceof ApiError ? error.status : 0;
      show(status === 404 || status === 422 ? 'closed' : status === 429 ? 'limited' : 'error');
    });
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [attempt, token]);

  return <main className="pay-date">
    <div className="card pay-date-card" aria-live="polite" aria-busy={view === 'loading'}>
      {view === 'loading' ? <p role="status">Checking the balance…</p>
        : view === 'closed' ? <EmptyState level={1} title="This link is no longer open">Ask the sender for a new link.</EmptyState>
        : view === 'error' || view === 'limited' ? <EmptyState level={1} title="The balance is unavailable"
          action={<button type="button" className="button primary" onClick={() => retry(n => n + 1)}>Try again</button>}>
          {view === 'limited' ? 'Please wait a minute before trying again.' : 'Try again later or contact the sender.'}</EmptyState>
        : <>
          <header className="pay-date-head">
            <p dir="auto">{view.business_name}</p>
            <p>Invoice <bdi>{view.invoice_number}</bdi></p>
          </header>
          <div className="pay-date-head">
            <h1>Balance due</h1>
            <strong className="pay-date-amount" dir="ltr">{formatMinor(view.currency, Number(view.outstanding_minor), {cents:true})}</strong>
            <p>{view.currency} · Due {formatDate(view.due_date)}</p>
          </div>
          <p className="fine-print">Test invoice. This page can’t take payments.</p>
        </>}
    </div>
    <p className="pay-date-brand"><BrandMark size={20}/>Vayad</p>
  </main>;
}
