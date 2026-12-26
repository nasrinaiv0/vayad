import {ChevronDown, Plus, Trash} from 'lucide-react';
import {Dialog} from '../../components/ui/Dialog';
import {Icon, SwitchRow} from '../../components/ui/primitives';
import {draftNumber, useDraft, type DraftLine, type TotalsState} from '../../lib/draft';
import {formatDecimal} from '../../lib/format';

type Patch = Partial<Omit<DraftLine, 'id'>>;
const TOO_LONG = '…';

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
  const tooLong = [line.quantity, line.unit_price, line.discount_percent, line.tax_percent, line.discount_amount].includes(TOO_LONG);
  return <Dialog open onClose={onClose} title={'Line item ' + n} size="sm" footer={<div className="button-row stretch">
    <button type="button" className="button secondary" disabled={!canAdd} onClick={onAdd}><Icon as={Plus} size={17}/>Add another</button>
    <button type="button" className="button primary" onClick={onClose}>Done</button></div>}>
    <div className="form-stack">
      <label className="field"><span className="field-label">Description</span>
        <input key={line.id} aria-label={'Description ' + n} data-autofocus={!line.description || undefined} value={line.description} maxLength={200} placeholder="Web design" onChange={event => change({description: event.target.value})}/></label>
      <div className="field-row two">
        <Amount label="Quantity" n={n} value={line.quantity} onChange={quantity => change({quantity})}/>
        <label className="field"><span className="field-label">Unit</span>
          <input aria-label={'Unit ' + n} maxLength={16} placeholder="hr, pc, day" value={line.unit} onChange={event => change({unit: event.target.value})}/></label>
      </div>
      <Amount label="Unit price" note={draft.currency} n={n} value={line.unit_price} onChange={unit_price => change({unit_price})}/>
      <div className="field-row two">
        <Amount label="Discount %" n={n} value={line.discount_percent} onChange={discount_percent => change({discount_percent})}/>
        <Amount label="Tax %" n={n} value={line.tax_percent} onChange={tax_percent => change({tax_percent})}/>
      </div>
      <details className="draft-extra line-more">
        <summary>Fixed discount and inclusive tax<Icon as={ChevronDown} size={18}/></summary>
        <div className="form-stack">
          <label className="field"><span className="field-label">Fixed discount ({draft.currency})</span>
            <input inputMode="decimal" placeholder="0.00" value={line.discount_amount ?? ''} onChange={event => change({discount_amount: draftNumber(event.target.value)})}/></label>
          <SwitchRow label="Price includes tax" checked={line.tax_inclusive === true} onChange={tax_inclusive => change({tax_inclusive})}/>
        </div>
      </details>
      {tooLong && <p className="field-hint" role="alert">Number too long. Replace the … with a shorter number.</p>}
      <div className="line-total-row" aria-live="polite"><span>Line total</span>
        <strong className="amount">{total !== undefined ? formatDecimal(draft.currency, total) : totals.status === 'loading' ? 'Calculating…' : '—'}</strong></div>
      {totals.status === 'invalid' && <p role="alert" className="inline-error">{totals.message}</p>}
      {draft.lines.length > 1 && <button type="button" className="button danger block" aria-label={'Remove line ' + n} onClick={() => onRemove(line)}><Icon as={Trash} size={17}/>Remove</button>}
    </div>
  </Dialog>;
}

/** A number typed as text: the server reads it exactly as it was written. Entering it selects it, so typing replaces the 0. */
function Amount({label, note, n, value, onChange}: {label: string; note?: string; n: number; value: string; onChange: (value: string) => void}) {
  return <label className="field"><span className="field-label">{note ? `${label} (${note})` : label}</span>
    <input aria-label={`${label} ${n}`} inputMode="decimal" value={value} onFocus={event => event.target.select()} onChange={event => onChange(draftNumber(event.target.value))}/></label>;
}
