import {useId, useState, type ReactNode} from 'react';
import {amountToType, readAmount, type AmountRule} from '../../lib/amount';
import {draftNumber} from '../../lib/draft';

/**
 * A number typed as text and shown in the person's own way of writing it. What was understood is kept at once, and the field shows
 * it when they leave it. What can't be read stays as they wrote it, with the reason under it.
 */
export function AmountField({label, name, placeholder, autoFocus, value, rule, problem, hint, onChange}: {
  label: string; name?: string; placeholder?: string; autoFocus?: boolean; value: string; rule: AmountRule; problem: string; hint?: ReactNode; onChange: (value: string) => void;
}) {
  const id = useId();
  const [typed, setTyped] = useState<string | null>(null);
  function change(text: string) {
    const kept = draftNumber(text), read = readAmount(kept, rule);
    setTyped(kept);
    onChange('value' in read ? read.value : kept);
  }
  return <div className="amount-field"><label className="field"><span className="field-label">{label}</span>
    <input aria-label={name} inputMode="decimal" autoComplete="off" placeholder={placeholder} data-autofocus={autoFocus || undefined} value={typed ?? (problem ? value : amountToType(value))}
      aria-invalid={problem ? true : undefined} aria-describedby={problem || hint ? id : undefined}
      onFocus={event => event.target.select()} onChange={event => change(event.target.value)} onBlur={() => setTyped(null)}/></label>
    {/* Read out only after the person has left the field, not for every key. */}
    {problem ? <p id={id} className="field-error" role={typed === null ? 'alert' : undefined}>{problem}</p> : hint && <p id={id} className="field-hint">{hint}</p>}
  </div>;
}
