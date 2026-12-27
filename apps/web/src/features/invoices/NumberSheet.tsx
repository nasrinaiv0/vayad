import {Dialog} from '../../components/ui/Dialog';

const MOST = 80;

/** The number of this invoice. A new invoice gets the next one by itself, and any other can be typed. */
export function NumberSheet({number, next, used, saved, onNumber, onClose}: {
  number: string;
  /** The next free number, or null while it isn't known. */
  next: string | null;
  /** The number that another invoice turned out to have. */
  used: string;
  /** This invoice was saved before without a number. It gets one only when the person says so. */
  saved: boolean; onNumber: (number: string) => void; onClose: () => void;
}) {
  const taken = used !== '' && number.trim() === used;
  const offered = next !== null && next !== number.trim() && (taken || (saved && !number.trim())) ? next : null;
  const hint = number.trim() ? 'The next invoice counts on from this number.'
    : saved ? 'This invoice has no number.' : 'The number is added when you save.';
  return <Dialog open live onClose={onClose} title="Invoice number" size="sm"
    footer={<button type="button" className={taken && offered ? 'button secondary block' : 'button primary block'} onClick={onClose}>Done</button>}>
    <div className="form-stack">
      <label className="field"><span className="field-label">Invoice number</span>
        <input value={number} maxLength={MOST} autoComplete="off" autoCapitalize="characters" data-autofocus={taken || undefined} aria-invalid={taken || undefined} aria-describedby="number-hint"
          placeholder={saved ? undefined : next ?? undefined} onChange={event => onNumber(event.target.value)}/></label>
      <div id="number-hint">{taken ? <p role="alert" className="inline-error">{`${used} is already used. Choose another number.`}</p> : <p className="field-hint">{hint}</p>}</div>
      {offered && <button type="button" className={taken ? 'button primary block' : 'button secondary block'} onClick={() => { onNumber(offered); onClose(); }}>{taken ? `Use ${offered}` : `Add number ${offered}`}</button>}
    </div>
  </Dialog>;
}
