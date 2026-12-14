import {Check, CircleSlash} from 'lucide-react';
import {Icon} from '../../../components/ui/primitives';
import {formatDecimal} from '../../../lib/format';
import type {RowOutcome} from './table';

const money = (currency: string, value: string) => /^\d+(\.\d+)?$/.test(value) ? formatDecimal(currency, value) : value;
const percent = (value: string) => value === '0' ? '—' : value + '%';

/** Every source row in sheet order: ready items in full, skipped rows with the reason. Scrolls inside its own frame. */
export function ImportTable({rows, currency}: {rows: readonly RowOutcome[]; currency: string}) {
  return <div className="import-table-wrap" role="region" aria-label="Imported rows" tabIndex={0}>
    <table className="import-table">
      <thead><tr>
        <th scope="col" className="num">Row</th><th scope="col">Description</th><th scope="col" className="num">Qty</th>
        <th scope="col">Unit</th><th scope="col" className="num">Unit price</th><th scope="col" className="num">Disc.</th>
        <th scope="col" className="num">Tax</th><th scope="col"><span className="visually-hidden">Status</span></th>
      </tr></thead>
      <tbody>{rows.map(entry => entry.status === 'skipped'
        ? <tr key={entry.row} className="is-skipped">
            <td className="num">{entry.row}</td>
            <td colSpan={6}><span className="skipped-cells">{entry.cells.filter(Boolean).join(' · ') || 'Empty row'}</span><small>{entry.reason}</small></td>
            <td className="row-state"><Icon as={CircleSlash} size={15}/><span className="visually-hidden">Skipped</span></td>
          </tr>
        : <tr key={entry.row} className={entry.status === 'over-limit' ? 'is-over' : undefined}>
            <td className="num">{entry.row}</td>
            <td className="desc">{entry.line.description || <span className="muted">No description</span>}</td>
            <td className="num">{entry.line.quantity}</td>
            <td>{entry.line.unit || '—'}</td>
            <td className="num">{money(currency, entry.line.unit_price)}</td>
            <td className="num">{percent(entry.line.discount_percent)}</td>
            <td className="num">{percent(entry.line.tax_percent)}</td>
            <td className="row-state">{entry.status === 'ready'
              ? <><Icon as={Check} size={15}/><span className="visually-hidden">Ready</span></>
              : <small>Over limit</small>}</td>
          </tr>)}
      </tbody>
    </table>
  </div>;
}
