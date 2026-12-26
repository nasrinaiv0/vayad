import {useEffect, useRef} from 'react';
import {addDays, useDraftTotals, type Draft} from '../../lib/draft';
import {DesignedPaper} from '../design/DesignedPaper';
import {draftPaperLines} from './draftText';

/** Preview a competing revision without writing over the account's only device copy. */
export function RevisionChoice({latest, choose}: {latest: Draft; choose: (source: 'local' | 'latest') => void}) {
  const {state: totals, retry} = useDraftTotals(latest);
  const ready = totals.status === 'ready' ? totals.totals : null;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  return <>
    <h3 ref={heading} tabIndex={-1}>Latest workspace revision</h3>
    <p className="field-hint">Restore your edits to review them before saving a new revision. Replacing them discards your local changes.</p>
    <DesignedPaper source={latest} branded number="DRAFT" status="" seller="Your business" client={latest.clientName}
      currency={latest.currency} issueDate={latest.issueDate} dueDate={addDays(latest.issueDate, latest.termsDays)}
      lines={draftPaperLines(latest, totals)} subtotal={ready?.subtotal ?? null} discount={ready?.discount_total ?? null}
      beforeTax={latest.lines.some(line => line.tax_inclusive) ? ready?.taxable_total ?? null : null}
      tax={ready?.tax_total ?? null} total={ready?.total ?? null} draft/>
    {totals.status === 'loading' && <p role="status">Checking totals…</p>}
    {(totals.status === 'error' || totals.status === 'invalid') && <p role="alert" className="inline-error">{totals.message}
      {totals.status === 'error' && <button type="button" className="link-button" onClick={retry}>Retry</button>}</p>}
    <div className="button-row stretch">
      <button type="button" className="button primary" onClick={() => choose('local')}>Restore my edits</button>
      <button type="button" className="button secondary" onClick={() => choose('latest')}>Replace with latest revision</button>
    </div>
  </>;
}
