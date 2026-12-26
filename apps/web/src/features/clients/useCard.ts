import {useCallback, useEffect, useState} from 'react';
import {useDraft} from '../../lib/draft';
import {useSubscription} from '../../lib/entitlement';
import {addCard, changeCard, findCard} from './clientCards';
import {newCard, type ClientCard} from './contacts';
import type {Ways} from './reach';

const LONGEST_MS = 8_000;
export type Patch = Partial<Pick<ClientCard, 'email'> & Ways>;
type Found = {name: string; card: ClientCard | 'several' | null; failed?: boolean};

/** The client an invoice is for, with every way to reach them. A failed read only means that less is known. */
export function useCard(owner: string | null, client: {name: string; email: string}) {
  const paid = useSubscription();
  const {assertDeviceSession} = useDraft();
  const [found, setFound] = useState<Found>();
  const {name, email} = client;
  useEffect(() => {
    if (!owner || !name.trim()) return undefined;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(LONGEST_MS)]);
    findCard({owner, paid}, {name, email}, signal).then((card): Found => ({name, card}), (): Found => ({name, card: null, failed: true}))
      .then(next => { if (!controller.signal.aborted) setFound(next); });
    return () => controller.abort();
  }, [owner, paid, name, email]);

  const answer = found?.name === name ? found.card : null, several = answer === 'several', card = several ? null : answer, unread = found?.failed === true;
  const known = !owner || !name.trim() || found?.name === name;
  /** Keeps what the person just typed. A client who isn't in the list yet is added, so nobody types it twice. */
  const keep = useCallback(async (patch: Patch) => {
    if (!owner || !name.trim()) return;
    // Nobody knows which of the two it is for, so it counts for this message alone.
    if (several) return;
    // Without an answer the client may well be in the list, and a second entry would split their history.
    if (unread) throw new Error('Client list unavailable');
    const store = {owner, paid, assertDeviceSession}, signal = AbortSignal.timeout(LONGEST_MS);
    const next: ClientCard = {...(card ?? {...newCard(), name: name.trim(), email: email.trim()}), ...patch};
    if (card) await changeCard(store, card.id, patch, signal); else await addCard(store, next, signal);
    setFound({name, card: next});
  }, [owner, paid, assertDeviceSession, card, several, unread, name, email]);
  return {card, several, known, keep};
}
