import {useEffect, useState} from 'react';
import {useSubscription} from '../../lib/entitlement';
import {workspace} from '../../utils/supabase/client';
import {isContact, localContacts, type Contact} from '../clients/contacts';

const MOST = 500;
const same = (one: string, other: string) => one.trim().toLocaleLowerCase() === other.trim().toLocaleLowerCase();

/** The person's own clients, so an invoice from the chat can be for one of them. They are compared on this device and never sent. */
export function useOwnClients(owner: string | null): readonly Contact[] {
  const paid = useSubscription();
  const [clients, setClients] = useState<readonly Contact[]>([]);
  useEffect(() => {
    if (!owner) { setClients([]); return undefined; }
    if (!paid) {
      try { setClients(localContacts(owner)); } catch { setClients([]); }
      return undefined;
    }
    if (!workspace) return undefined;
    const controller = new AbortController();
    void workspace.from('workspace_clients').select('id,name,email').is('workspace_id', null).order('name').limit(MOST).abortSignal(controller.signal)
      .then(({data, error}) => { if (!controller.signal.aborted && !error && Array.isArray(data) && data.every(isContact)) setClients(data); });
    return () => controller.abort();
  }, [owner, paid]);
  return clients;
}

/** The saved client with this name. Two clients with one name stay the person's own choice. */
export function clientNamed(clients: readonly Contact[], name: string): Contact | null {
  const [only, ...others] = clients.filter(client => same(client.name, name));
  return only && !others.length ? only : null;
}
