import {useCallback, useEffect, useState} from 'react';
import {ApiError} from '../../../lib/api';
import {isUuid} from '../../../lib/personalRecords';
import {readCard} from '../clientCards';
import type {ClientCard} from '../contacts';
import {NO_WAYS} from '../reach';
import {loadClient, type ClientProfile} from './clientProfile';

export type ClientState = {status: 'loading'} | {status: 'error'} | {status: 'missing'}
  /** Without a profile only the contact is known: a Free account, or history that is not switched on yet. */
  | {status: 'ready'; contact: ClientCard; profile: ClientProfile | null;
    /** False when the ways to reach them couldn't be read. */
    waysKnown: boolean};

async function read(owner: string, id: string, source: 'device' | 'contact' | 'profile', signal: AbortSignal): Promise<ClientState> {
  if (source !== 'profile') {
    const contact = await readCard({owner, paid: source === 'contact'}, id, signal);
    return contact ? {status: 'ready', contact, profile: null, waysKnown: true} : {status: 'missing'};
  }
  if (!isUuid(id)) return {status: 'missing'};
  // The page still shows their history when only the ways can't be read.
  const [profile, card] = await Promise.all([loadClient(owner, id, signal), readCard({owner, paid: true}, id, signal).catch(() => undefined)]);
  return {status: 'ready', contact: {...(card ?? NO_WAYS), id: profile.id, name: profile.name, email: profile.email}, profile, waysKnown: card !== undefined};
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
    setState(old => old.status === 'ready' ? {...old, contact: {...old.contact, name: profile.name, email: profile.email}, profile} : old), []);
  return {state, reload, show};
}
