import {Dialog} from '../../components/ui/Dialog';
import {emptyParty, type SnapshotFields} from '../../lib/snapshotFields';
import {PartyFields} from './PartyFields';

const MOST_CUSTOM = 16;

/** Who the invoice is from, its numbers, and fields of the owner's own. */
export function SenderSheet({fields, newField, onNewField, onEdit, onClose}: {
  fields: SnapshotFields;
  /** The name of a field that was typed but not added yet. The editor keeps it while the sheet is closed. */
  newField: string; onNewField: (name: string) => void;
  onEdit: (change: (kept: SnapshotFields) => SnapshotFields) => void; onClose: () => void;
}) {
  const sender = {...emptyParty, ...fields.sender};
  const custom = Object.entries(fields.custom_fields ?? {});
  const wanted = newField.trim();
  const free = wanted !== '' && !custom.some(([name]) => name === wanted) && custom.length < MOST_CUSTOM;
  const set = (patch: Partial<SnapshotFields>) => onEdit(kept => ({...kept, ...patch}));
  const setCustom = (entries: ReadonlyArray<readonly [string, string]>) => set({custom_fields: Object.fromEntries(entries)});
  const add = () => { if (free) { setCustom([...custom, [wanted, '']]); onNewField(''); } };

  return <Dialog open onClose={onClose} title="Sender and references" size="sm" description="These details change on this invoice only."
    footer={<button type="button" className="button primary block" onClick={onClose}>Done</button>}>
    <div className="form-stack">
      <div className="field-row two">
        <label className="field"><span className="field-label">Draft number</span>
          <input value={fields.draft_number ?? ''} maxLength={80} autoComplete="off" onChange={event => set({draft_number: event.target.value})}/></label>
        <label className="field"><span className="field-label">Reference</span>
          <input value={fields.reference ?? ''} maxLength={80} autoComplete="off" onChange={event => set({reference: event.target.value})}/></label>
      </div>
      <fieldset className="form-stack editor-fieldset"><legend>Sender</legend>
        <label className="field"><span className="field-label">Sender name</span>
          <input value={sender.name} maxLength={120} autoComplete="organization" onChange={event => set({sender: {...sender, name: event.target.value}})}/></label>
        <PartyFields party={sender} onChange={next => set({sender: next})}/>
      </fieldset>
      <fieldset className="form-stack editor-fieldset"><legend>Custom fields</legend>
        {custom.map(([name, value]) => <div key={name} className="field">
          <label className="field"><span className="field-label">{name}</span><input value={value} maxLength={1000}
            onChange={event => setCustom(custom.map(([key, text]) => [key, key === name ? event.target.value : text] as const))}/></label>
          <button type="button" className="link-button" onClick={() => setCustom(custom.filter(([key]) => key !== name))}>Remove {name}</button>
        </div>)}
        {custom.length < MOST_CUSTOM && <form className="form-stack" onSubmit={event => { event.preventDefault(); add(); }}>
          <label className="field"><span className="field-label">New field name</span>
            <input value={newField} maxLength={64} autoComplete="off" onChange={event => onNewField(event.target.value)}/></label>
          <button type="submit" className="button secondary" disabled={!free}>Add custom field</button></form>}
      </fieldset>
    </div>
  </Dialog>;
}
