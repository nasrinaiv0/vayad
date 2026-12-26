import {useState, type FormEvent} from 'react';
import {Plus} from 'lucide-react';
import {Dialog} from '../../components/ui/Dialog';
import {Avatar, Icon, SearchField} from '../../components/ui/primitives';
import {RowsSkeleton} from '../../components/ui/Skeletons';
import {emptyParty, type Party, type SnapshotFields} from '../../lib/snapshotFields';
import {Address} from '../../components/ui/Address';
import type {Contact} from '../clients/contacts';
import {PartyFields} from './PartyFields';
import {useClientChoices} from './useClientChoices';

const NAME_LIMIT = 120;
const fold = (text: string) => text.trim().toLocaleLowerCase();
/** On a phone the list comes first, so the keyboard waits until someone wants to type. */
const typesFirst = () => window.matchMedia('(pointer: fine)').matches;

export interface ClientSheetProps {
  owner: string | null; sample: readonly string[];
  name: string; fields: SnapshotFields;
  /** Kept by the editor, so a half-typed name is still there after the sheet was closed. */
  search: string; onSearch: (text: string) => void;
  onChoose: (client: Contact) => void;
  onEdit: (name: string, customer: Party) => void;
  onClose: () => void;
}

/** Who the invoice is for: a client from the list or a new one, and the contact details printed under their name. */
export function ClientSheet(props: ClientSheetProps) {
  const {name, fields, onSearch, onChoose, onEdit, onClose} = props;
  const [step, setStep] = useState<'choose' | 'details'>(name ? 'details' : 'choose');
  const customer = {...emptyParty, ...fields.customer, name};

  if (step === 'choose') return <Dialog open live onClose={onClose} title="Bill to" size="sm" onBack={name ? () => setStep('details') : undefined}>
    <Choose {...props} onChoose={client => { onChoose(client); onSearch(''); onClose(); }}
      onNew={text => { onEdit(text, {...emptyParty, name: text}); onSearch(''); setStep('details'); }}/>
  </Dialog>;

  return <Dialog open live onClose={onClose} title="Bill to" size="sm" footer={<button type="button" className="button primary block" onClick={onClose}>Done</button>}>
    <div className="form-stack">
      <label className="field"><span className="field-label">Client name</span>
        <input value={name} maxLength={NAME_LIMIT} autoComplete="off" onChange={event => onEdit(event.target.value, {...customer, name: event.target.value})}/></label>
      <PartyFields party={customer} onChange={next => onEdit(name, next)}/>
      <button type="button" className="button secondary block" onClick={() => setStep('choose')}>Choose another client</button>
    </div>
  </Dialog>;
}

function Choose({owner, sample, search, onSearch, onChoose, onNew}: Pick<ClientSheetProps, 'owner' | 'sample' | 'search' | 'onSearch' | 'onChoose'> & {onNew: (name: string) => void}) {
  const {status, clients, retry} = useClientChoices({owner, sample, search});
  const typed = search.trim().slice(0, NAME_LIMIT);
  const match = clients.find(client => fold(client.name) === fold(typed));
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!typed) return;
    if (match) onChoose(match); else onNew(typed);
  }
  return <form className="client-choices" onSubmit={submit}>
    <SearchField label="Find or add a client" value={search} onChange={onSearch} placeholder="Search clients" autoFocus={typesFirst()}/>
    <p className="visually-hidden" role="status">{status === 'ready' ? clients.length === 1 ? '1 client found' : `${clients.length} clients found` : ''}</p>
    <ul className="rows" aria-label="Clients">
      {typed && !match && <li className="row-item"><button type="submit" className="row">
        <span className="row-icon accent"><Icon as={Plus} size={18}/></span>
        <span className="row-main"><strong>Add “{typed}”</strong><small>Use this name on the invoice</small></span></button></li>}
      {clients.map(client => <li key={client.id} className="row-item"><button type="button" className="row" onClick={() => onChoose(client)}>
        <Avatar name={client.name}/>
        <span className="row-main"><strong>{client.name}</strong>{client.email && <small><Address email={client.email}/></small>}</span></button></li>)}
    </ul>
    {status === 'loading' && !clients.length && <RowsSkeleton rows={3}/>}
    {status === 'ready' && !clients.length && !typed && <p className="muted-note">No clients yet. Type a name to add one to this invoice.</p>}
    {status === 'error' && <p role="alert" className="inline-error">Your clients couldn’t load. You can still type a name. <button type="button" className="link-button" onClick={retry}>Try again</button></p>}
  </form>;
}
