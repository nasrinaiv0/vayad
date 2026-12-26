import {useState} from 'react';
import {Chips} from '../../components/ui/primitives';
import {TITLE, TITLE_LIMIT} from '../design/documentTitle';
import './titleChoice.css';

const USUAL = [TITLE, 'Tax invoice', 'Billing statement'] as const;
const OWN = 'own';

/** What is printed above the number: one of three usual titles, or the person's own words. An empty `value` is the first one. */
export function TitleChoice({value, onChange}: {value: string; onChange: (title: string) => void}) {
  const title = value || TITLE;
  const [own, setOwn] = useState(!USUAL.some(usual => usual === title));
  // The field keeps a space at the end while it is typed. The invoice gets the words without it.
  const [words, setWords] = useState(own ? title : '');
  function choose(next: string) {
    setOwn(next === OWN);
    onChange(next === OWN ? words.trim() : next === TITLE ? '' : next);
  }
  return <div className="form-stack">
    <div className="title-choices"><Chips label="Title" value={own ? OWN : title} onChange={choose}
      options={[...USUAL.map(usual => ({value: usual as string, label: usual as string})), {value: OWN, label: 'Your own words'}]}/></div>
    {own && <label className="field"><span className="field-label">Your own words</span>
      <input value={words} autoFocus={words === ''} maxLength={TITLE_LIMIT} autoComplete="off" placeholder={TITLE} onChange={event => { setWords(event.target.value); onChange(event.target.value.trim()); }}/></label>}
    <p className="field-hint">Some countries require certain words on an invoice.</p>
  </div>;
}
