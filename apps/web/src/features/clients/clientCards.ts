import {contactsKey} from '../../lib/draft';
import {assertPersonalSession} from '../../lib/personalRecords';
import {workspace} from '../../utils/supabase/client';
import {cardOf, isContact, localContacts, type ClientCard} from './contacts';

/** Where an account keeps its clients: Free on this device, Premium in the cloud. */
export interface CardStore {owner: string; paid: boolean; assertDeviceSession: () => void}
/** The same name as the service sees it, whatever the capitals and spaces. */
const key = (name: string) => name.replace(/\s+/g, ' ').trim().toLowerCase();
const COLUMNS = 'id,name,email,phone,messenger,instagram,telegram,channel,opted_out';
const literal = (text: string) => text.replace(/[\\_%]/g, sign => '\\' + sign);

async function cloud(owner: string, signal: AbortSignal) {
  if (!workspace) throw new Error('Client storage unavailable');
  const token = await assertPersonalSession(owner, signal);
  return {table: workspace.from('workspace_clients'), authorization: 'Bearer ' + token};
}
function cards(rows: {data: unknown; error: unknown}): ClientCard[] {
  if (rows.error || !Array.isArray(rows.data) || !rows.data.every(isContact)) throw new Error('Client storage unavailable');
  return rows.data.map(cardOf);
}

/** One client with every way to reach them, or null when this account has no such client. */
export async function readCard({owner, paid}: Pick<CardStore, 'owner' | 'paid'>, id: string, signal: AbortSignal): Promise<ClientCard | null> {
  if (!paid) return localContacts(owner).map(cardOf).find(card => card.id === id) ?? null;
  const {table, authorization} = await cloud(owner, signal);
  const found = cards(await table.select(COLUMNS).is('workspace_id', null).eq('id', id).limit(1).setHeader('Authorization', authorization).abortSignal(signal));
  return found.find(card => card.id === id) ?? null;
}

/** The client an invoice is for. An invoice knows them by name, and the email address settles two with the same name. Without it nobody is guessed, because the message would open at another person: the answer is `several`. */
export async function findCard({owner, paid}: Pick<CardStore, 'owner' | 'paid'>, client: {name: string; email: string}, signal: AbortSignal): Promise<ClientCard | 'several' | null> {
  const name = key(client.name), email = client.email.trim().toLowerCase();
  if (!name) return null;
  let found: ClientCard[];
  if (paid) {
    const {table, authorization} = await cloud(owner, signal);
    found = cards(await table.select(COLUMNS).is('workspace_id', null).ilike('name', literal(client.name.trim())).order('id').limit(20)
      .setHeader('Authorization', authorization).abortSignal(signal));
  } else found = localContacts(owner).map(cardOf);
  const same = found.filter(card => key(card.name) === name);
  return same.find(card => email && card.email.toLowerCase() === email) ?? (same.length > 1 ? 'several' : same[0] ?? null);
}

export async function addCard({owner, paid, assertDeviceSession}: CardStore, card: ClientCard, signal: AbortSignal): Promise<void> {
  if (!paid) {
    const others = localContacts(owner).filter(entry => entry.id !== card.id);
    assertDeviceSession();
    localStorage.setItem(contactsKey(owner), JSON.stringify([...others, card]));
    return;
  }
  const {table, authorization} = await cloud(owner, signal);
  const {error} = await table.insert(card).select('id').setHeader('Authorization', authorization).abortSignal(signal).single();
  if (error) throw error;
}

/** Changes only what is given, so a detail that couldn't be read is never replaced by an empty one. */
export async function changeCard({owner, paid, assertDeviceSession}: CardStore, id: string, changes: Partial<Omit<ClientCard, 'id'>>, signal: AbortSignal): Promise<void> {
  if (!paid) {
    const contacts = localContacts(owner);
    if (!contacts.some(entry => entry.id === id)) throw new Error('This client is gone');
    assertDeviceSession();
    localStorage.setItem(contactsKey(owner), JSON.stringify(contacts.map(entry => entry.id === id ? {...entry, ...changes} : entry)));
    return;
  }
  const {table, authorization} = await cloud(owner, signal);
  const {error} = await table.update(changes).eq('id', id).is('workspace_id', null).select('id')
    .setHeader('Authorization', authorization).abortSignal(signal).single();
  if (error) throw error;
}

export async function deleteCard({owner, paid, assertDeviceSession}: CardStore, id: string, signal: AbortSignal): Promise<void> {
  if (!paid) {
    const others = localContacts(owner).filter(entry => entry.id !== id);
    assertDeviceSession();
    localStorage.setItem(contactsKey(owner), JSON.stringify(others));
    return;
  }
  const {table, authorization} = await cloud(owner, signal);
  // Ask for the deleted row back: a row the account cannot delete returns nothing, which is not success.
  const {error} = await table.delete().eq('id', id).is('workspace_id', null).select('id').setHeader('Authorization', authorization).abortSignal(signal).single();
  if (error) throw error;
}
