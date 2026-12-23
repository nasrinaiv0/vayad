import {contactsKey} from '../../lib/draft';

export type Contact = {id: string; name: string; email: string};

export function isContact(value: unknown): value is Contact {
  return typeof value === 'object' && value !== null && 'id' in value && typeof value.id === 'string' &&
    'name' in value && typeof value.name === 'string' && 'email' in value && typeof value.email === 'string';
}

export function localContacts(owner: string): Contact[] {
  const data: unknown = JSON.parse(localStorage.getItem(contactsKey(owner)) ?? '[]');
  if (!Array.isArray(data) || !data.every(isContact)) throw new Error('Invalid contacts');
  return data;
}
