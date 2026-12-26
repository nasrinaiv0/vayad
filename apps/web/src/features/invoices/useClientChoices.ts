import {useEffect, useState} from 'react';
import {useSubscription} from '../../lib/entitlement';
import {workspace} from '../../utils/supabase/client';
import {isContact, localContacts, type Contact} from '../clients/contacts';

const MOST = 20;
const includes = (name: string, term: string) => name.toLocaleLowerCase().includes(term.toLocaleLowerCase());

async function savedClients(term: string, signal: AbortSignal): Promise<Contact[]> {
  if (!workspace) return [];
  let query = workspace.from('workspace_clients').select('id,name,email').is('workspace_id', null);
  if (term) query = query.ilike('name', '%' + term.replace(/[\\_%]/g, mark => '\\' + mark) + '%');
  const {data, error} = await query.order('name').order('id').limit(MOST).abortSignal(signal);
  if (error || !Array.isArray(data) || !data.every(isContact)) throw new Error('Clients unavailable');
  return data;
}

export type ClientChoices = {status: 'loading' | 'ready' | 'error'; clients: readonly Contact[]};

/** The clients this invoice can go to. While a new search runs, the last answer stays, narrowed to what was typed. */
export function useClientChoices({owner, sample, search}: {owner: string | null; sample: readonly string[]; search: string}): ClientChoices & {retry: () => void} {
  const paid = useSubscription();
  const [answer, setAnswer] = useState<ClientChoices>({status: 'loading', clients: []});
  const [attempt, setAttempt] = useState(0);
  const term = search.trim();

  useEffect(() => {
    if (!owner) return undefined;
    const controller = new AbortController();
    setAnswer(old => ({...old, status: 'loading'}));
    const timer = window.setTimeout(async () => {
      try {
        const clients = paid ? await savedClients(term, controller.signal)
          : localContacts(owner).filter(client => includes(client.name, term)).sort((a, b) => a.name.localeCompare(b.name)).slice(0, MOST);
        if (!controller.signal.aborted) setAnswer({status: 'ready', clients});
      } catch {
        if (!controller.signal.aborted) setAnswer({status: 'error', clients: []});
      }
    }, term ? 180 : 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [owner, paid, term, attempt]);

  const retry = () => setAttempt(n => n + 1);
  if (!owner) return {status: 'ready', clients: sample.filter(name => includes(name, term)).map(name => ({id: name, name, email: ''})), retry};
  return {...answer, clients: answer.clients.filter(client => includes(client.name, term)), retry};
}
