import {contactsKey} from '../../lib/draft';
import {NO_WAYS, waysOf, type Ways} from './reach';

export type Contact = {id: string; name: string; email: string};
/** A client with every way to reach them. */
export type ClientCard = Contact & Ways;

export function isContact(value: unknown): value is Contact {
  return typeof value === 'object' && value !== null && 'id' in value && typeof value.id === 'string' &&
    'name' in value && typeof value.name === 'string' && 'email' in value && typeof value.email === 'string';
}
export const cardOf = (contact: Contact): ClientCard => ({id: contact.id, name: contact.name, email: contact.email, ...waysOf(contact)});
export const newCard = (id: string = crypto.randomUUID()): ClientCard => ({id, name: '', email: '', ...NO_WAYS});

export function localContacts(owner: string): Contact[] {
  const data: unknown = JSON.parse(localStorage.getItem(contactsKey(owner)) ?? '[]');
  if (!Array.isArray(data) || !data.every(isContact)) throw new Error('Invalid contacts');
  return data;
}
