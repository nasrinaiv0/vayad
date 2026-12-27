import {useEffect, useState} from 'react';
import {isAbort} from '../../lib/api';
import {isTotals, termsLabel, type DraftCurrency, type Totals} from '../../lib/draft';
import {formatDecimal} from '../../lib/format';
import {usePlanRequest} from '../../lib/planRequest';
import {unitFor} from '../invoices/draftText';
import type {DraftProposal} from './proposal';

type Quote = {status: 'loading'} | {status: 'ready'; subtotal: string} | {status: 'unavailable'};

/** The one line of a proposed invoice. Its amount always comes from the totals service, never from the chat. */
export function DraftSummary({proposal, currency}: {proposal: DraftProposal; currency: DraftCurrency}) {
  const request = usePlanRequest();
  const [quote, setQuote] = useState<Quote>({status: 'loading'});
  const {client, description, quantity, unit, unitPrice, termsDays, asks} = proposal;

  useEffect(() => {
    const controller = new AbortController();
    setQuote({status: 'loading'});
    request('/api/v1/draft/invoice-totals', (v): v is Totals => isTotals(v, currency, [false]), controller.signal,
      {currency, items: [{description, quantity, unit, unit_price: unitPrice}]})
      .then(totals => { if (!controller.signal.aborted) setQuote({status: 'ready', subtotal: totals.subtotal}); })
      .catch((error: unknown) => { if (!controller.signal.aborted && !isAbort(error)) setQuote({status: 'unavailable'}); });
    return () => controller.abort();
  }, [currency, description, quantity, unit, unitPrice, request]);

  // A price that nobody named is asked for below. Zero would look like one.
  const priced = Number(unitPrice) > 0;
  const amount = quote.status === 'ready' ? formatDecimal(currency, quote.subtotal) : quote.status === 'loading' ? '…' : '—';
  return <>
    <strong>{client || 'No client yet'}</strong>
    <div className="answer-line"><span>{description}<small>{quantity}{unit ? ' ' + unitFor(quantity, unit) : ''}{priced && <> × {formatDecimal(currency, unitPrice)}</>}</small></span>
      {priced && <strong className="amount">{amount}</strong>}</div>
    {termsDays !== undefined && <span>{termsLabel(termsDays)}</span>}
    <small>{quote.status === 'unavailable' ? 'The total couldn’t load. The editor works it out again.' : 'Before tax. You can change everything in the editor.'}</small>
    {asks && <ul className="answer-asks" aria-label="To check">{asks.map(ask => <li key={ask}>{ask}</li>)}</ul>}
  </>;
}
