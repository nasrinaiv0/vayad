import type {ReactNode} from 'react';
import type {TotalsState} from '../../lib/draft';
import {formatDecimal} from '../../lib/format';

/** The total and the one next step, always in reach above the message bar. A problem with the total is said here too. */
export function EditorBar({currency, totals, onRetry, onReview, children}: {
  currency: string; totals: TotalsState; onRetry: () => void; onReview: () => void; children?: ReactNode;
}) {
  const problem = totals.status === 'invalid' || totals.status === 'error';
  return <div className="editor-bar">
    {children}
    {problem && <p role="alert" className="inline-error">{totals.message}{totals.status === 'error' && <> <button type="button" className="link-button" onClick={onRetry}>Retry</button></>}</p>}
    <div className="editor-total"><span id="editor-total">Total</span>
      <strong data-testid="quote-total" aria-live="polite" aria-labelledby="editor-total">{totals.status === 'ready' ? formatDecimal(currency, totals.totals.total) : totals.status === 'loading' ? 'Calculating…' : 'Not calculated'}</strong></div>
    <button type="button" className="button primary" data-review disabled={totals.status !== 'ready'} onClick={onReview}>Review</button>
  </div>;
}

const isZero = (value: string) => /^0(\.0+)?$/.test(value);

/** How the total is made up. The total itself stands in the bar, so it is never out of sight. */
export function TotalParts({currency, totals, inclusive}: {currency: string; totals: TotalsState; inclusive: boolean}) {
  const ready = totals.status === 'ready' ? totals.totals : null;
  const money = (value: string | undefined) => value === undefined ? '—' : formatDecimal(currency, value);
  return <div className="card summary"><dl>
    <div><dt>{inclusive ? 'Quoted subtotal' : 'Subtotal'}</dt><dd>{money(ready?.subtotal)}</dd></div>
    {ready && !isZero(ready.discount_total) && <div><dt>Discounts</dt><dd>−{money(ready.discount_total)}</dd></div>}
    {inclusive && <div><dt>Subtotal before tax</dt><dd>{money(ready?.taxable_total)}</dd></div>}
    <div><dt>{inclusive ? 'Tax (included where marked)' : 'Tax'}</dt><dd>{money(ready?.tax_total)}</dd></div>
  </dl></div>;
}
