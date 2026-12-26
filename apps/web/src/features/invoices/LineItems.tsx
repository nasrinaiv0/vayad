import {lazy, Suspense, useState} from 'react';
import {FileSpreadsheet, FileText, Plus} from 'lucide-react';
import {Icon} from '../../components/ui/primitives';
import {useToast} from '../../components/ui/Toast';
import {importRoom, isBlankDraftLine, priceAtCurrencyPrecision, termsLabel, useDraft, type TotalsState} from '../../lib/draft';
import {formatDecimal, longAmount} from '../../lib/format';
import {isDraftCurrency} from '../../lib/markets';
import {lineDetail} from './draftText';
import type {DraftedInvoice} from './lineImport/ImportAnalysis';

const LineImportDialog = lazy(() => import('./lineImport/LineImportDialog').then(m => ({default: m.LineImportDialog})));
const MOST_LINES = 50;

/** What the invoice is for: each item with its amount, one button to add and one to import a sheet. */
export function LineItems({totals, onOpen, onAdd}: {totals: TotalsState; onOpen: (id: number) => void; onAdd: () => void}) {
  const {draft, replace, importLines} = useDraft();
  const toast = useToast();
  const [importing, setImporting] = useState(false);
  const ready = totals.status === 'ready' ? totals.totals : null;
  const blank = isBlankDraftLine(draft.lines), room = importRoom(draft.lines);

  /** A new invoice from the sheet: the last client's details and the saved draft that was open must not carry over. */
  function create(invoice: DraftedInvoice) {
    if (!isDraftCurrency(invoice.currency)) return;
    const {cloud: _cloud, pendingSave: _pending, draftOrigin: _origin, legacy: _legacy, snapshot, ...kept} = draft;
    replace({...kept, ...(snapshot ? {snapshot: {...snapshot, customer: null, draft_number: null, reference: null}} : {}),
      clientName: invoice.clientName, currency: invoice.currency, issueDate: invoice.issueDate,
      termsDays: invoice.termsDays, printedTerms: termsLabel(invoice.termsDays), notes: invoice.notes,
      lines: invoice.lines.map((line, id) => ({...line, id, unit_price: priceAtCurrencyPrecision(line.unit_price, invoice.currency)}))});
    toast(invoice.lines.length === 1 ? 'Your invoice has 1 item' : `Your invoice has ${invoice.lines.length} items`, 'success');
  }

  return <section aria-labelledby="lines-title" className="lines-block">
    <h2 id="lines-title" className="block-title">Items</h2>
    <ul className="card list-card lines">
      {draft.lines.map((line, index) => { const amount = ready ? formatDecimal(draft.currency, ready.lines[index]?.total ?? '') : '—'; return <li key={line.id} className="row-item">
        <button type="button" className="row" data-long={longAmount(amount)} onClick={() => onOpen(line.id)}>
          <span className="row-icon"><Icon as={FileText} size={17}/></span>
          {/* Accessible name = "Edit line N:" + the visible text (WCAG 2.5.3). */}
          <span className="row-main"><span className="visually-hidden">Edit line {index + 1}: </span>
            <strong>{line.description || (blank ? 'Your first item' : `Item ${index + 1}`)}</strong>
            <small>{blank ? 'Add what you provided and its price' : <>{lineDetail(line, draft.currency)}{line.discount_percent !== '0' && ` · −${line.discount_percent}%`}{line.tax_percent !== '0' && ` · tax ${line.tax_percent}%`}</>}</small></span>
          <span className="row-end"><strong className="amount">{amount}</strong></span>
        </button>
      </li>; })}
    </ul>
    <div className="line-actions">
      <button type="button" className="button dashed" onClick={onAdd} disabled={draft.lines.length >= MOST_LINES}><Icon as={Plus} size={18}/>Add line item</button>
      <button type="button" className="button secondary import" onClick={() => setImporting(true)} disabled={room <= 0}
        aria-haspopup="dialog" aria-label="Import line items from a spreadsheet"><Icon as={FileSpreadsheet} size={18}/><span>Import</span></button>
    </div>
    {importing && <Suspense fallback={null}><LineImportDialog currency={draft.currency} room={room} onClose={() => setImporting(false)}
      current={draft} replacing={!blank || !!draft.clientName.trim()} onCreate={create}
      onImport={lines => {
        const added = Math.min(lines.length, room);
        importLines(lines);
        toast(added === 1 ? 'Added 1 line item' : `Added ${added} line items`, 'success');
      }}/></Suspense>}
  </section>;
}
