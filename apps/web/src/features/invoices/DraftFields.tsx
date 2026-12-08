import {useState} from 'react';
import {emptyParty, type Party, type SnapshotFields} from '../../lib/snapshotFields';

const partyInputs = [
  ['name', 'Sender name', 120], ['address', 'Address', 1000], ['email', 'Email', 254],
  ['phone', 'Phone', 80], ['tax_id', 'Tax ID', 80], ['website', 'Website', 254],
] as const;

export function DraftFields({fields, onChange}: {fields: SnapshotFields; onChange: (fields: SnapshotFields) => void}) {
  const [fieldName, setFieldName] = useState('');
  const custom = Object.entries(fields.custom_fields ?? {});
  const onParty = (who: 'sender' | 'customer', key: keyof Party, value: string) => {
    onChange({...fields, [who]: {...emptyParty, ...fields[who], [key]: value}});
  };
  const addCustom = () => {
    const name = fieldName.trim();
    if (!name || custom.some(([key]) => key === name) || custom.length >= 16) return;
    onChange({...fields, custom_fields: Object.fromEntries([...custom, [name, '']])});
    setFieldName('');
  };
  return <details className="draft-extra">
    <summary>Sender, contacts and references</summary>
    <div className="form-stack">
      {(['sender', 'customer'] as const).map(who => <fieldset key={who} className="form-stack">
        <legend>{who === 'sender' ? 'Sender' : 'Customer contact'}</legend>
        {partyInputs.filter(([key]) => key !== 'name' || who === 'sender').map(([key, label, limit]) =>
          <label className="field" key={key}><span className="field-label">{label}</span>
            {key === 'address'
              ? <textarea value={fields[who]?.[key] ?? ''} maxLength={limit} onChange={event => onParty(who, key, event.target.value)}/>
              : <input value={fields[who]?.[key] ?? ''} maxLength={limit} onChange={event => onParty(who, key, event.target.value)}/>}
          </label>)}
      </fieldset>)}
      <label className="field"><span className="field-label">Draft number</span><input value={fields.draft_number ?? ''} maxLength={80}
        onChange={event => onChange({...fields, draft_number: event.target.value})}/></label>
      <label className="field"><span className="field-label">Reference</span><input value={fields.reference ?? ''} maxLength={80}
        onChange={event => onChange({...fields, reference: event.target.value})}/></label>
      <label className="field"><span className="field-label">Payment instructions</span><textarea value={fields.payment_instructions ?? ''} maxLength={1000}
        onChange={event => onChange({...fields, payment_instructions: event.target.value})}/></label>
      <fieldset className="form-stack">
        <legend>Custom fields</legend>
        {custom.map(([name, value]) => <div key={name} className="field">
          <label className="field"><span className="field-label">{name}</span><input value={value} maxLength={1000}
            onChange={event => onChange({...fields, custom_fields: Object.fromEntries(custom.map(([key, text]) =>
              [key, key === name ? event.target.value : text]))})}/></label>
          <button type="button" className="link-button" onClick={() => onChange({...fields, custom_fields:
            Object.fromEntries(custom.filter(([key]) => key !== name))})}>Remove {name}</button>
        </div>)}
        {custom.length < 16 && <><label className="field"><span className="field-label">New field name</span>
          <input value={fieldName} maxLength={64} onChange={event => setFieldName(event.target.value)}/></label>
          <button type="button" className="button secondary" disabled={!fieldName.trim() || custom.some(([key]) => key === fieldName.trim())} onClick={addCustom}>Add custom field</button></>}
      </fieldset>
    </div>
  </details>;
}
