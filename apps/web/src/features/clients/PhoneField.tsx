import {useMemo} from 'react';
import {callingCode, callingCountries, homeCountry, readPhone, splitPhone} from './reach';
import './phoneField.css';

export interface PhoneEntry {country: string; number: string}
export const phoneEntry = (phone: string, home: string): PhoneEntry => {
  if (!phone) return {country: homeCountry(home), number: ''};
  const {country, rest} = splitPhone(phone, homeCountry(home));
  return {country, number: rest};
};
/** The number as it is stored, or null while it can't be one. */
export const phoneOf = ({country, number}: PhoneEntry): string | null => readPhone(number, country);

/** Every country by its name, with its code. The names come from the browser, in the language of the app. */
function useCountries() {
  return useMemo(() => {
    const names = new Intl.DisplayNames([document.documentElement.lang || 'en'], {type: 'region'});
    return callingCountries.map(code => ({code, name: names.of(code) ?? code})).sort((a, b) => a.name.localeCompare(b.name));
  }, []);
}

/** One field: the country's code, then the number. A pasted number with its own code chooses the country itself. */
export function PhoneField({label, value, onChange, problem, note, autoFocus = false, readOnly = false, id}: {
  label: string; value: PhoneEntry; onChange: (next: PhoneEntry) => void; problem?: string; note?: string; autoFocus?: boolean; readOnly?: boolean; id: string;
}) {
  const countries = useCountries();
  function type(number: string) {
    const whole = /^\s*(\+|00)/.test(number) ? readPhone(number, value.country) : null;
    if (!whole) { onChange({...value, number}); return; }
    const {country, rest} = splitPhone(whole, value.country);
    onChange({country, number: rest});
  }
  return <div className="field">
    <label className="field-label" htmlFor={id}>{label}</label>
    <div className="phone-field">
      <span className="phone-code"><span aria-hidden="true">+{callingCode(value.country)}</span>
        <select aria-label="Country of the number" value={value.country} disabled={readOnly} onChange={event => onChange({...value, country: event.target.value})}>
          {countries.map(({code, name}) => <option key={code} value={code}>{`${name} (+${callingCode(code)})`}</option>)}</select></span>
      <input id={id} type="tel" inputMode="tel" autoComplete="off" maxLength={40} value={value.number} readOnly={readOnly}
        data-autofocus={autoFocus || undefined} aria-invalid={problem ? true : undefined} aria-describedby={problem || note ? id + '-note' : undefined}
        onChange={event => type(event.target.value)}/>
    </div>
    {problem ? <p id={id + '-note'} role="alert" className="field-error">{problem}</p> : note && <p id={id + '-note'} className="field-hint">{note}</p>}
  </div>;
}
