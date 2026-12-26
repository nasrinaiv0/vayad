import {useEffect, useState} from 'react';
import {isObject} from '../../lib/api';
import {assertPersonalSession} from '../../lib/personalRecords';
import {workspace} from '../../utils/supabase/client';
import {DRAFT_SUMMARY, draftSummary, type DraftSummary} from '../account/privateWorkspace';
import {isContact, localContacts, type Contact} from '../clients/contacts';

export type FoundDraft = DraftSummary & {id: string; currency: string};
interface Found {clients: readonly Contact[]; drafts: readonly FoundDraft[]}
export type FoundState = {status: 'idle' | 'loading' | 'error'} | ({status: 'ready'} & Found);

const MOST = 5;
const TIMEOUT_MS = 10_000;

/** Looks through the account's own clients and saved drafts. Free clients are on this device, so nothing is asked online. */
export function useFound(owner: string | null, paid: boolean, withDrafts: boolean, term: string): {state: FoundState; retry: () => void} {
  const [state, setState] = useState<FoundState>({status: 'idle'});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!owner || !term) { setState({status: 'idle'}); return undefined; }
    if (!paid) { setState(onDevice(owner, term)); return undefined; }
    const controller = new AbortController();
    setState({status: 'loading'});
    const timer = window.setTimeout(() => {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(TIMEOUT_MS)]);
      void online(owner, term, withDrafts, signal)
        .then((found): FoundState => ({status: 'ready', ...found}), (): FoundState => ({status: 'error'}))
        .then(next => { if (!controller.signal.aborted) setState(next); });
    }, 220);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [owner, paid, withDrafts, term, attempt]);
  return {state, retry: () => setAttempt(n => n + 1)};
}

function onDevice(owner: string, term: string): FoundState {
  const match = (text: string) => text.toLocaleLowerCase().includes(term.toLocaleLowerCase());
  try {
    return {status: 'ready', drafts: [], clients: localContacts(owner).filter(c => match(c.name) || match(c.email))
      .sort((a, b) => a.name.localeCompare(b.name)).slice(0, MOST)};
  } catch { return {status: 'error'}; }
}

async function online(owner: string, term: string, withDrafts: boolean, signal: AbortSignal): Promise<Found> {
  const client = workspace;
  if (!client) throw new Error('Search unavailable');
  const authorization = 'Bearer ' + await assertPersonalSession(owner, signal);
  const pattern = '%' + term.replace(/[\\_%]/g, c => '\\' + c) + '%';
  const rows = async (request: PromiseLike<{data: unknown; error: unknown}>): Promise<unknown[]> => {
    const {data, error} = await request;
    if (error || !Array.isArray(data)) throw new Error('Search unavailable');
    return data;
  };
  const clientsBy = (column: 'name' | 'email') => rows(client.from('workspace_clients').select('id,name,email').is('workspace_id', null)
    .ilike(column, pattern).order('name').limit(MOST).setHeader('Authorization', authorization).abortSignal(signal));
  const draftsBy = (field: 'client_name' | 'draft_number') => rows(client.from('invoice_draft_snapshots')
    .select(DRAFT_SUMMARY + ',draft:invoice_drafts!inner(currency,created_at)').eq('owner_id', owner)
    .ilike('snapshot->content->>' + field, pattern).order('draft(created_at)', {ascending: false}).limit(3 * MOST)
    .setHeader('Authorization', authorization).abortSignal(signal));
  const [clients, documents] = await Promise.all([
    Promise.all([clientsBy('name'), clientsBy('email')]),
    withDrafts ? Promise.all([draftsBy('client_name'), draftsBy('draft_number')]) : [],
  ]);
  const drafts = unique(documents.flat().flatMap(foundDraft));
  // A draft saved again replaces the earlier one, so only the newest of each is offered.
  const later = drafts.length ? await rows(client.from('invoice_draft_snapshots').select('previous_draft_id').eq('owner_id', owner)
    .in('previous_draft_id', drafts.map(draft => draft.id)).setHeader('Authorization', authorization).abortSignal(signal)) : [];
  const replaced = new Set(later.filter(isObject).map(row => row.previous_draft_id));
  return {clients: unique(clients.flat().filter(isContact)).slice(0, MOST), drafts: drafts.filter(draft => !replaced.has(draft.id)).slice(0, MOST)};
}

function foundDraft(row: unknown): FoundDraft[] {
  if (!isObject(row) || typeof row.draft_id !== 'string' || !isObject(row.draft) || typeof row.draft.currency !== 'string') return [];
  const summary = draftSummary(row);
  return summary ? [{id: row.draft_id, currency: row.draft.currency, ...summary}] : [];
}

function unique<T extends {id: string}>(items: readonly T[]): T[] {
  return [...new Map(items.map(item => [item.id, item])).values()];
}
