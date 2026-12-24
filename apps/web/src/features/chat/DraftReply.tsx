import {useEffect, useState} from 'react';
import {isAbort} from '../../lib/api';
import {isTotals, type DraftCurrency, type Totals} from '../../lib/draft';
import {formatDecimal} from '../../lib/format';
import {usePlanRequest} from '../../lib/planRequest';
import type {DraftProposal} from './proposal';

type Quote = {status: 'loading'} | {status: 'ready'; subtotal: string} | {status: 'unavailable'};

/** A proposed invoice. The subtotal always comes from the totals service, and nothing is saved before the review. */
export function DraftReply({proposal, currency, declined, onReview, onDecline}: {
  proposal: DraftProposal; currency: DraftCurrency; declined: boolean; onReview: () => void; onDecline: () => void;
}) {
  const request = usePlanRequest();
  const [quote, setQuote] = useState<Quote>({status: 'loading'});
  const {client, description, quantity, unit, unitPrice} = proposal;

  useEffect(() => {
    if (declined) return undefined;
    const controller = new AbortController();
    setQuote({status: 'loading'});
    request('/api/v1/draft/invoice-totals', (v): v is Totals => isTotals(v, currency, [false]), controller.signal,
      {currency, items: [{description, quantity, unit, unit_price: unitPrice}]})
      .then(totals => { if (!controller.signal.aborted) setQuote({status: 'ready', subtotal: totals.subtotal}); })
      .catch((error: unknown) => { if (!controller.signal.aborted && !isAbort(error)) setQuote({status: 'unavailable'}); });
    return () => controller.abort();
  }, [declined, currency, description, quantity, unit, unitPrice, request]);

  if (declined) return <p>Okay, I discarded that proposal. Nothing was changed.</p>;
  return <>
    <p>I prepared a draft for your review.</p>
    <div className="proposal">
      <strong>{client || 'Client not set'}</strong>
      <small>{description}</small>
      <div className="proposal-line"><span>{quantity}{unit ? ' ' + unit : ''} × {formatDecimal(currency, unitPrice)}</span>
        <strong className="amount">{quote.status === 'ready' ? formatDecimal(currency, quote.subtotal) : quote.status === 'loading' ? '…' : '—'}</strong></div>
      <small className="tone-warning">{quote.status === 'unavailable' ? 'The total couldn’t load. It is worked out again in the editor.' : 'Tax requires verification'}</small>
    </div>
    <div className="chat-actions">
      <button type="button" className="button primary" onClick={onReview}>Review draft</button>
      <button type="button" className="button ghost" onClick={onDecline}>Decline</button>
    </div>
  </>;
}
