import type {Draft, DraftLine, TotalsState} from '../../lib/draft';
import {formatDecimal, localToday, symbolFor} from '../../lib/format';
import type {SnapshotFields} from '../../lib/snapshotFields';
import {documentTitle} from '../design/documentTitle';
import type {PaperLine} from './InvoicePaper';

export function lineDetail(line: DraftLine, currency: string): string {
  const price = /^\d+(\.\d{1,4})?$/.test(line.unit_price) ? formatDecimal(currency, line.unit_price) : symbolFor(currency) + (line.unit_price || '0');
  return `${line.quantity || '0'}${line.unit ? ' ' + line.unit : ''} × ${price}${line.tax_inclusive ? ' · price includes tax' : ''}`;
}

export function invoiceText(draft: Draft, totals: TotalsState): string {
  const ready = totals.status === 'ready' ? totals.totals : null;
  const fields = draft.snapshot, number = fields?.draft_number?.trim();
  return [documentTitle(fields) + (number ? ' ' + number : ''), draft.clientName ? 'Bill to: ' + draft.clientName : '',
    fields?.sender?.name ? 'From: ' + fields.sender.name : '',
    fields?.reference ? 'Reference: ' + fields.reference : '',
    ...draft.lines.map((line, i) => {
      const result = ready?.lines[i];
      const quantity = line.quantity + (line.unit ? ' ' + line.unit : '');
      const detail = ['Item ' + (i + 1) + (line.description ? ' · ' + line.description : ''),
        quantity + ' × ' + draft.currency + ' ' + line.unit_price];
      if (result) {
        if (!/^0(\.0+)?$/.test(result.discount)) detail.push('Discount ' + draft.currency + ' ' + result.discount);
        detail.push((line.tax_inclusive ? 'Included tax ' : 'Tax ') + draft.currency + ' ' + result.tax);
        detail.push('Line total ' + draft.currency + ' ' + result.total);
      }
      return detail.join(' · ');
    }),
    draft.notes,
    ...(fields?.custom_fields ? Object.entries(fields.custom_fields).map(([name, value]) => name + ': ' + value) : []),
    ready ? `Total due: ${draft.currency} ${ready.total}` : 'Total not calculated'].filter(Boolean).join('\n');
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
