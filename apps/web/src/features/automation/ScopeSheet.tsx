import {useState} from 'react';
import {Dialog} from '../../components/ui/Dialog';
import {SwitchRow} from '../../components/ui/primitives';
import type {Scope} from './collection';
import type {ClientIntent, Recipient} from './MapPeople';
import {ScopePicker, type ChoiceSource} from './ScopePicker';

export type ScopeView = {kind: 'folders'} | {kind: 'clients'; intent: ClientIntent; recipient?: Recipient | undefined};
export const hasClients = (scope: Scope) => scope.all_clients || !!scope.client_ids?.length;
const title = (view: ScopeView) => view.kind === 'folders' ? 'Invoice folders' : view.recipient?.name ??
  (view.intent === 'groups' ? 'Choose groups' : view.intent === 'all' ? 'All clients' : 'Choose clients');

/** Which invoices the plan looks after: the folders they are in, and who they are for. */
export function ScopeSheet({view, scope: initial, source, editable, action, save, close}: {
  view: ScopeView; scope: Scope; source: ChoiceSource; editable: boolean;
  /** The step this choice leads to. It needs at least one client, so the sheet stays open without one. */
  action?: string; save: (scope: Scope) => void; close: () => void;
}) {
  const [scope, setScope] = useState<Scope>(() => view.kind === 'clients' && view.intent === 'all' && editable ? {...initial, all_clients: true} : initial);
  const [nobody, setNobody] = useState(false);
  const select = (patch: Partial<Scope>) => { setNobody(false); setScope({...scope, ...patch}); };
  // Keep individual choices while All is checked so an accidental toggle
  // can be undone. Only send a single, unambiguous scope to the server.
  const apply = () => save({...scope, ...(scope.all_clients ? {client_ids: [], client_group_ids: []} : {}), ...(scope.all_folders ? {folder_ids: []} : {})});
  if (view.kind === 'folders' && source.whose === 'own') return <Dialog open size="sm" title="Invoices" onClose={close}>
    <p>This plan looks after every unpaid invoice of the clients you choose.</p>
    <p className="fine-print">Folders are for shared businesses.</p>
    <div className="button-row stretch"><button type="button" className="button primary" onClick={close}>Done</button></div>
  </Dialog>;
  return <Dialog open size="md" title={title(view)} onClose={close}>
    <form className="form-stack" onSubmit={event => { event.preventDefault(); if (action && !hasClients(scope)) setNobody(true); else if (editable) apply(); }}>
      <fieldset className="node-fields" disabled={!editable}>
        {view.kind === 'folders' ? <>
          <p>Select folders with issued invoices.</p>
          <SwitchRow label="All folders" checked={scope.all_folders} onChange={all_folders => select({all_folders})}/>
          {!scope.all_folders && <ScopePicker kind="folders" source={source} selected={scope.folder_ids ?? []} change={folder_ids => select({folder_ids})}/>}
        </> : view.recipient ? <OneRecipient recipient={view.recipient} scope={scope} select={select}/> : <>
          <p>{source.whose === 'own' ? 'Choose who gets reminders. You see every invoice before anything starts.' : view.intent === 'groups' ? 'Select groups to include their clients. Each invoice is counted once.' : 'Choose who to include. Each invoice is counted once.'}</p>
          <SwitchRow label={source.whose === 'own' ? 'All my clients' : 'All eligible clients'} checked={scope.all_clients} onChange={all_clients => select({all_clients})}/>
          {!scope.all_clients && kindsFor(source.whose, view.intent).map(kind => {
            const key = kind === 'groups' ? 'client_group_ids' : 'client_ids';
            return <ScopePicker key={kind} kind={kind} source={source} selected={scope[key] ?? []} change={ids => select({[key]: ids})}/>;
          })}
        </>}
      </fieldset>
      {editable && <>{source.whose !== 'own' && <p className="fine-print">This changes the plan only. Nothing is sent.</p>}
        {nobody && <p role="alert" className="inline-error">Choose at least one client.</p>}
        <div className="button-row stretch"><button type="button" className="button secondary" onClick={close}>Cancel</button>
          <button type="submit" className="button primary">{action ?? 'Save changes'}</button></div></>}
    </form>
  </Dialog>;
}

/** Groups belong to a business, so a person's own account chooses clients only. */
function kindsFor(whose: ChoiceSource['whose'], intent: ClientIntent): ReadonlyArray<'groups' | 'clients'> {
  if (whose !== 'business') return ['clients'];
  return intent === 'groups' ? ['groups', 'clients'] : ['clients', 'groups'];
}

function OneRecipient({recipient, scope, select}: {recipient: Recipient; scope: Scope; select: (patch: Partial<Scope>) => void}) {
  const key = recipient.group ? 'client_group_ids' : 'client_ids', included = scope[key] ?? [];
  return <>
    <p>Choose whether to include this {recipient.group ? 'group' : 'client'} in this plan.</p>
    <SwitchRow label={recipient.name} checked={included.includes(recipient.id)}
      onChange={on => select({[key]: on ? [...included, recipient.id] : included.filter(id => id !== recipient.id)})}>
      <bdi>{recipient.name}</bdi>
    </SwitchRow>
    {(recipient.group || !!scope.client_group_ids?.length) && <p className="fine-print">This only changes this selection. A client can still be included through another group.</p>}
  </>;
}
