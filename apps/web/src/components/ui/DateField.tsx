import {useId, useState} from 'react';

export const FIRST_DAY = '1900-01-01', LAST_DAY = '2100-12-31';
const PROBLEM = 'Choose a year between 1900 and 2100.';
/** Text order is date order here, because only a year with four digits gets this far. */
const usable = (day: string) => /^\d{4}-/.test(day) && day >= FIRST_DAY && day <= LAST_DAY;

/** A day, kept only when its year makes sense. While a year is being typed it passes through years like 0002 and 0020. */
export function DateField({label, value, className = 'field', onChange}: {
  label: string; value: string; className?: string; onChange: (day: string) => void;
}) {
  const id = useId();
  const [typed, setTyped] = useState<string | null>(null);
  const [left, setLeft] = useState(false);
  // A fifth digit is wrong at once. A year that is still too short is only wrong after the person has left the field.
  const problem = typed !== null && (left || typed.length > LAST_DAY.length || typed > LAST_DAY);
  function change(day: string) {
    if (!day) return;
    setLeft(false);
    if (usable(day)) { setTyped(null); onChange(day); } else setTyped(day);
  }
  return <div className={className}><label className="field"><span className="field-label">{label}</span>
    <input type="date" required min={FIRST_DAY} max={LAST_DAY} value={typed ?? value} aria-invalid={problem || undefined} aria-describedby={problem ? id : undefined}
      onChange={event => change(event.target.value)} onBlur={() => setLeft(true)}/></label>
    {problem && <p id={id} role="alert" className="field-error">{PROBLEM}</p>}
  </div>;
}
