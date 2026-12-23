import {useCallback, useEffect, useState} from 'react';
import {ApiError} from '../../../lib/api';
import {isUuid} from '../../../lib/personalRecords';
import {workspace} from '../../../utils/supabase/client';
import {isContact, localContacts, type Contact} from '../contacts';
import {loadClient, type ClientProfile} from './clientProfile';

export type ClientState = {status: 'loading'} | {status: 'error'} | {status: 'missing'}
  /** Without a profile only the contact is known: a Free account, or history that is not switched on yet. */
  | {status: 'ready'; contact: Contact; profile: ClientProfile | null};

async function cloudContact(id: string, signal: AbortSignal): Promise<Contact | null> {
  if (!workspace) throw new Error('Client storage unavailable');
  const {data, error} = await workspace.from('workspace_clients').select('id,name,email').is('workspace_id', null).eq('id', id).limit(1).abortSignal(signal);
  if (error || !Array.isArray(data) || !data.every(isContact)) throw new Error('Client storage unavailable');
  return data.find(entry => entry.id === id) ?? null;
}

async function read(owner: string, id: string, source: 'device' | 'contact' | 'profile', signal: AbortSignal): Promise<ClientState> {
  if (source === 'profile') {
    if (!isUuid(id)) return {status: 'missing'};
    const profile = await loadClient(owner, id, signal);
    return {status: 'ready', contact: {id: profile.id, name: profile.name, email: profile.email}, profile};
  }
  const contact = source === 'device' ? localContacts(owner).find(entry => entry.id === id) ?? null : await cloudContact(id, signal);
  return contact ? {status: 'ready', contact, profile: null} : {status: 'missing'};
}

export function useClient(owner: string, id: string, source: 'device' | 'contact' | 'profile') {
  const [state, setState] = useState<ClientState>({status: 'loading'});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    read(owner, id, source, controller.signal)
      .then(next => { if (!controller.signal.aborted) setState(next); })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setState({status: error instanceof ApiError && error.status === 404 ? 'missing' : 'error'});
      });
    return () => controller.abort();
  }, [owner, id, source, attempt]);
  const reload = useCallback(() => setAttempt(n => n + 1), []);
  const show = useCallback((profile: ClientProfile) =>
    setState({status: 'ready', contact: {id: profile.id, name: profile.name, email: profile.email}, profile}), []);
  return {state, reload, show};
}
