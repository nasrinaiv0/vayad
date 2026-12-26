import type {Draft, DraftLine, TotalsState} from '../../lib/draft';
import {formatDecimal, localToday, symbolFor} from '../../lib/format';
import type {SnapshotFields} from '../../lib/snapshotFields';
import type {PaperLine} from './InvoicePaper';

export function lineDetail(line: DraftLine, currency: string): string {
  const price = /^\d+(\.\d{1,4})?$/.test(line.unit_price) ? formatDecimal(currency, line.unit_price) : symbolFor(currency) + (line.unit_price || '0');
  return `${line.quantity || '0'}${line.unit ? ' ' + line.unit : ''} × ${price}${line.tax_inclusive ? ' · price includes tax' : ''}`;
}

export function draftPaperLines(draft: Draft, totals: TotalsState): PaperLine[] {
  return draft.lines.map((line, i) => ({
    description: line.description || 'Item ' + (i + 1),
    detail: lineDetail(line, draft.currency),
    amount: totals.status === 'ready' ? totals.totals.lines[i]?.total ?? '' : '',
  }));
}

/** A new invoice with the same client, items and look. It has its own date, and no number until it gets one. */
export function copyOf(draft: Draft, fields: SnapshotFields): Draft {
  const {cloud: _cloud, pendingSave: _pending, draftOrigin: _origin, legacy: _legacy, ...content} = draft;
  return {...content, issueDate: localToday(), snapshot: {...fields, draft_number: null}};
}
