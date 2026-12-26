import {ListChecks, Plus, UserPlus, Users} from 'lucide-react';
import {Icon} from '../../components/ui/primitives';
import type {Options, Scope} from './collection';
import type {Whose} from './ScopePicker';

export type ClientIntent = 'people' | 'groups' | 'all';
export type Recipient = {id: string; group: boolean; name: string};
export interface People { shown: readonly Recipient[]; more: number; viaScope: boolean; columns: number }

function selectedClients(scope: Scope, options: Options, whose: Whose): Recipient[] {
  if (scope.all_clients) return [{name: whose === 'own' ? 'All my clients' : 'All eligible clients', id: 'all', group: true}];
  const nameOf = (rows: Options['clients'], id: string, one: string) =>
    rows.find(row => row.id === id)?.name || (options.waiting ? one : `Unavailable ${one.toLowerCase()} · ${id.slice(-8)}`);
  return [
    ...(scope.client_ids ?? []).map(id => ({id, group: false, name: nameOf(options.clients, id, 'Client')})),
    ...(scope.client_group_ids ?? []).map(id => ({id, group: true, name: nameOf(options.groups, id, 'Group')})),
  ];
}

/** The chosen folders in a few words, or nothing while none is chosen. */
export function folderLabel({all_folders, folder_ids: ids = []}: Scope, options: Options, whose: Whose): string {
  if (whose === 'own') return 'Unpaid invoices';
  if (all_folders) return 'All folders';
  if (ids.length === 1) return options.folders.find(f => f.id === ids[0])?.name ?? '1 folder';
  return ids.length ? ids.length + ' folders' : '';
}

export function peopleLabel(scope: Scope, options: Options, whose: Whose): string {
  const names = selectedClients(scope, options, whose).map(({name}) => name);
  return names.length > 2 ? `${names[0]} and ${names.length - 1} more` : names.join(' and ');
}

/** Up to three people or groups. The client of an invoice being traced is always one of them. */
export function peopleOn(scope: Scope, options: Options, whose: Whose, matched: string | undefined): People {
  const selected = selectedClients(scope, options, whose);
  const direct = selected.find(person => !person.group && person.id === matched);
  // A match through a group identifies the invoice's recipient, not which of
  // several overlapping groups included them. Show that person only once.
  if (matched && !direct) return {viaScope: true, more: 0, columns: 2,
    shown: [{id: matched, group: false, name: options.clients.find(c => c.id === matched)?.name ?? 'Invoice client'}]};
  const shown = selected.slice(0, 3);
  if (direct && !shown.includes(direct)) shown[2] = direct;
  return {shown, viaScope: false, more: selected.length - shown.length, columns: shown.length ? shown.length + 1 : whose === 'own' ? 2 : 3};
}

export function MapPeople({people, scope, whose, matched, onClients}: {
  people: People; scope: Scope; whose: Whose; matched: string | undefined; onClients: (intent: ClientIntent, recipient?: Recipient) => void;
}) {
  const {shown, viaScope, more} = people;
  const open = (person: Recipient) => viaScope ? onClients(scope.all_clients ? 'people' : 'groups')
    : person.id === 'all' ? onClients('people') : onClients(person.group ? 'groups' : 'people', person);
  return <div className="map-clients" role="group" aria-label="Clients and groups" data-flip="">
    {shown.length ? <>
      {shown.map((person, i) => <button key={(person.group ? 'g' : 'c') + person.id} type="button" data-box={'person-' + i} aria-haspopup="dialog" title={person.name}
        aria-current={matched && matched === person.id && !person.group ? 'true' : undefined} onClick={() => open(person)}>
        <span className="map-avatar" aria-hidden="true">{person.group ? <Icon as={Users} size={18}/> : Array.from(person.name.trim())[0]?.toUpperCase()}</span>
        <span className="map-client-name">{person.name}</span>
      </button>)}
      <button type="button" data-box={'person-' + shown.length} aria-haspopup="dialog" onClick={() => onClients('people')}>
        <span className="visually-hidden">Choose clients, </span><Icon as={Plus} size={22}/><span>{more > 0 ? '+' + more + ' more' : 'Edit'}</span>
      </button>
    </> : <>
      <button type="button" data-box="person-0" aria-haspopup="dialog" onClick={() => onClients('people')} aria-label="Choose clients"><Icon as={UserPlus} size={20}/>Clients</button>
      {whose !== 'own' && <button type="button" data-box="person-1" aria-haspopup="dialog" onClick={() => onClients('groups')}><Icon as={Users} size={20}/>Groups</button>}
      <button type="button" data-box={whose === 'own' ? 'person-1' : 'person-2'} aria-haspopup="dialog" onClick={() => onClients('all')}><Icon as={ListChecks} size={20}/>All clients</button>
    </>}
  </div>;
}
