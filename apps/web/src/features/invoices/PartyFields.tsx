import type {Party} from '../../lib/snapshotFields';

const INPUTS = [
  {key: 'email', label: 'Email', limit: 254, type: 'email'}, {key: 'phone', label: 'Phone', limit: 80, type: 'tel'},
  {key: 'tax_id', label: 'Tax ID', limit: 80, type: 'text'}, {key: 'website', label: 'Website', limit: 254, type: 'url'},
] as const;

/** Contact details as they are printed under a name, for the sender and for the client. */
export function PartyFields({party, onChange}: {party: Party; onChange: (next: Party) => void}) {
  return <>
    <label className="field"><span className="field-label">Address</span>
      <textarea rows={2} value={party.address} maxLength={1000} onChange={event => onChange({...party, address: event.target.value})}/></label>
    {INPUTS.map(({key, label, limit, type}) => <label className="field" key={key}><span className="field-label">{label}</span>
      <input type={type} value={party[key]} maxLength={limit} autoComplete="off" onChange={event => onChange({...party, [key]: event.target.value})}/></label>)}
  </>;
}
