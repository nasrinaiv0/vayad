import {useEffect, useState} from 'react';
import {useSubscription} from '../../lib/entitlement';
import {workspace} from '../../utils/supabase/client';
import {localContacts} from '../clients/contacts';

const MOST = 500;
const isNamed = (row: unknown): row is {name: string} => typeof row === 'object' && row !== null && 'name' in row && typeof row.name === 'string';

/** The names of the person's own clients, so a draft can match one. They are compared on this device and never sent. */
export function useClientNames(owner: string | null): readonly string[] {
  const paid = useSubscription();
  const [names, setNames] = useState<readonly string[]>([]);
  useEffect(() => {
    if (!owner) { setNames([]); return undefined; }
    if (!paid) {
      try { setNames(localContacts(owner).map(contact => contact.name)); } catch { setNames([]); }
      return undefined;
    }
    if (!workspace) return undefined;
    const controller = new AbortController();
    void workspace.from('workspace_clients').select('name').is('workspace_id', null).order('name').limit(MOST).abortSignal(controller.signal)
      .then(({data, error}) => { if (!controller.signal.aborted && !error && Array.isArray(data) && data.every(isNamed)) setNames(data.map(row => row.name)); });
    return () => controller.abort();
  }, [owner, paid]);
  return names;
}
