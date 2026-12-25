import {useId, useRef, useState, type FormEvent} from 'react';
import {Dialog} from '../../components/ui/Dialog';
import {usePreferences} from '../../lib/preferences';
import {MAX_DETAILS, MAX_NAME, type PaymentMethod} from '../design/scan';
import {CodeField} from './CodeField';
import {hintFor, presetsFor} from './presets';

const EMPTY: PaymentMethod = {name: '', details: '', code: null};

/** One payment method in a sheet. Nothing changes until it is saved, and only a complete method can be. */
export function MethodForm({method, onSave, onClose}: {method: PaymentMethod | null; onSave: (method: PaymentMethod) => void; onClose: () => void}) {
  const form = useId();
  const [{country}] = usePreferences();
  const nameField = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(method ?? EMPTY);
  const [link, setLink] = useState<string | null>(null);
  const [codeError, setCodeError] = useState('');
  const [empty, setEmpty] = useState(false);
  const presets = presetsFor(country);
  const known = presets.some(preset => preset.name === draft.name);
  const patch = (change: Partial<PaymentMethod>) => { setEmpty(false); setDraft(current => ({...current, ...change})); };

  function submit(event: FormEvent) {
    event.preventDefault();
    // The sheet can open over a page that is itself a form, and React passes submits up to it.
    event.stopPropagation();
    if (link?.trim() && !draft.code) { setCodeError('This link can’t be used. It has to start with https://'); return; }
    const saved = {name: draft.name.trim(), details: draft.details.trim(), code: draft.code ?? null};
    if (!saved.details && !saved.code) { setEmpty(true); return; }
    onSave(saved);
  }

  return <Dialog open onClose={onClose} title={method ? `Edit ${method.name}` : 'Add a payment method'}
    footer={<button type="submit" form={form} className="button primary block">{method ? 'Save changes' : 'Add method'}</button>}>
    <form id={form} className="method-form" onSubmit={submit}>
      <div className="preset-chips" role="group" aria-label="Common names">
        {presets.map(({name}) => <button key={name} type="button" className="chip" aria-pressed={draft.name === name} onClick={() => patch({name})}>{name}</button>)}
        <button type="button" className="chip" aria-pressed={draft.name !== '' && !known} onClick={() => { if (known) patch({name: ''}); nameField.current?.focus(); }}>Other</button>
      </div>
      <label className="field"><span className="field-label">Name</span>
        <input ref={nameField} required pattern=".*\S.*" maxLength={MAX_NAME} autoComplete="off" value={draft.name} onChange={event => patch({name: event.target.value})}/></label>
      <label className="field"><span className="field-label">Details <small>printed beside the code</small></span>
        <textarea rows={2} maxLength={MAX_DETAILS} placeholder={hintFor(draft.name)} value={draft.details} onChange={event => patch({details: event.target.value})}/></label>
      <CodeField code={draft.code ?? null} link={link} name={draft.name} error={codeError}
        onCode={code => patch({code})} onLink={setLink} onError={setCodeError}/>
      {empty && <p role="alert" className="field-error">Add details or a QR code, so clients know where to pay.</p>}
    </form>
  </Dialog>;
}
