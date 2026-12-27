import {ChevronDown, Plus, Trash} from 'lucide-react';
import {AmountField} from '../../components/ui/AmountField';
import {Dialog} from '../../components/ui/Dialog';
import {Icon, SwitchRow} from '../../components/ui/primitives';
import {useDraft, type DraftLine, type TotalsState} from '../../lib/draft';
import {formatDecimal} from '../../lib/format';
import {lineProblem, lineRule, wrongAmount, type LineAmount} from '../../lib/lineAmounts';

type Patch = Partial<Omit<DraftLine, 'id'>>;

/** One item of the invoice. Every change is in the draft at once, so closing the sheet never loses anything. */
export function LineSheet({index, totals, canAdd, onAdd, onRemove, onClose}: {
  index: number; totals: TotalsState; canAdd: boolean; onAdd: () => void; onRemove: (line: DraftLine) => void; onClose: () => void;
}) {
  const {draft, updateLine} = useDraft();
  const line = draft.lines[index];
  if (!line) return null;
  const n = index + 1;
  const change = (patch: Patch) => updateLine(line.id, patch);
  const total = totals.status === 'ready' ? totals.totals.lines[index]?.total : undefined;
  const amount = (field: LineAmount) => ({value: line[field] ?? '', rule: lineRule(field, draft.currency), problem: lineProblem(line, field, draft.currency), onChange: (value: string) => change({[field]: value})});
  return <Dialog open live onClose={onClose} title={'Line item ' + n} size="sm" footer={<div className="button-row stretch">
    <button type="button" className="button secondary" disabled={!canAdd} onClick={onAdd}><Icon as={Plus} size={17}/>Add another</button>
    <button type="button" className="button primary" onClick={onClose}>Done</button></div>}>
    <div className="form-stack">
      <label className="field"><span className="field-label">Description</span>
        <input key={line.id} aria-label={'Description ' + n} data-autofocus={!line.description || undefined} value={line.description} maxLength={200} placeholder="Web design" onChange={event => change({description: event.target.value})}/></label>
      <div className="field-row two">
        <AmountField label="Quantity" name={'Quantity ' + n} {...amount('quantity')}/>
        <label className="field"><span className="field-label">Unit</span>
          <input aria-label={'Unit ' + n} maxLength={16} placeholder="hr, pc, day" value={line.unit} onChange={event => change({unit: event.target.value})}/></label>
      </div>
      <AmountField label={`Unit price (${draft.currency})`} name={'Unit price ' + n} {...amount('unit_price')}/>
      <div className="field-row two">
        <AmountField label="Discount %" name={'Discount % ' + n} {...amount('discount_percent')}/>
        <AmountField label="Tax %" name={'Tax % ' + n} {...amount('tax_percent')}/>
      </div>
      <details className="draft-extra line-more">
        <summary>Fixed discount and inclusive tax<Icon as={ChevronDown} size={18}/></summary>
        <div className="form-stack">
          <AmountField label={`Fixed discount (${draft.currency})`} placeholder="0.00" {...amount('discount_amount')}/>
          <SwitchRow label="Price includes tax" checked={line.tax_inclusive === true} onChange={tax_inclusive => change({tax_inclusive})}/>
        </div>
      </details>
      <div className="line-total-row" aria-live="polite"><span>Line total</span>
        <strong className="amount">{total !== undefined ? formatDecimal(draft.currency, total) : totals.status === 'loading' ? 'Calculating…' : '—'}</strong></div>
      {totals.status === 'invalid' && !wrongAmount([line], draft.currency) && <p role="alert" className="inline-error">{totals.message}</p>}
      {draft.lines.length > 1 && <button type="button" className="button danger block" aria-label={'Remove line ' + n} onClick={() => onRemove(line)}><Icon as={Trash} size={17}/>Remove</button>}
    </div>
  </Dialog>;
}
