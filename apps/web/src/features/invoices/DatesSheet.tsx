import {Dialog} from '../../components/ui/Dialog';
import {Chips} from '../../components/ui/primitives';
import {SearchPicker} from '../../components/ui/SearchPicker';
import {addDays, termsLabel, useDraft} from '../../lib/draft';
import {formatDate} from '../../lib/format';
import {currencies} from '../../lib/markets';

const TERMS = [0, 7, 14, 30, 60];
const choices = currencies.filter(currency => currency.minor_units !== null).map(({code, name}) => ({code, name}));

/** When it is issued, when it is due, and the currency of every amount. */
export function DatesSheet({onCurrency, onClose}: {onCurrency: (code: string) => void; onClose: () => void}) {
  const {draft, update} = useDraft();
  const terms = TERMS.includes(draft.termsDays) ? TERMS : [...TERMS, draft.termsDays];
  return <Dialog open live onClose={onClose} title="Dates and currency" size="sm" footer={<button type="button" className="button primary block" onClick={onClose}>Done</button>}>
    <div className="form-stack">
      <label className="field"><span className="field-label">Invoice date</span>
        <input type="date" value={draft.issueDate} required onChange={event => event.target.value && update({issueDate: event.target.value})}/></label>
      <div className="field"><span className="field-label" aria-hidden="true">Payment terms</span>
        <div className="terms-choices"><Chips label="Payment terms" value={String(draft.termsDays)} options={terms.map(days => ({value: String(days), label: termsLabel(days)}))}
          onChange={value => update({termsDays: Number(value), printedTerms: termsLabel(Number(value))})}/></div>
        <p className="field-hint"><span role="status">Due {formatDate(addDays(draft.issueDate, draft.termsDays))}</span></p></div>
      <SearchPicker label="Currency" value={draft.currency} options={choices} placeholder="Search currencies" onChange={onCurrency}
        hint="Prices keep their numbers. Vayad does not convert them."/>
    </div>
  </Dialog>;
}
