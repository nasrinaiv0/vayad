import {useEffect, useState} from 'react';
import {isObject} from '../../lib/api';
import {isDraftCurrency} from '../../lib/markets';
import {workspace} from '../../utils/supabase/client';
import {DRAFT_SUMMARY, draftSummary, type DraftSummary} from '../account/privateWorkspace';

export type ScheduleSource = {currency: string; summary?: DraftSummary};

/**
 * A schedule keeps copying the invoice it was made for, also after that invoice was changed
 * or left the first page of the list. Those are read by id so the schedule still has a name.
 */
export function useScheduleSources(owner: string | undefined, ids: string[]): ReadonlyMap<string, ScheduleSource> {
  const [found, setFound] = useState<ReadonlyMap<string, ScheduleSource>>(new Map());
  const wanted = [...new Set(ids)].sort().join(',');
  useEffect(() => {
    if (!workspace || !owner || !wanted) return;
    const controller = new AbortController(), list = wanted.split(',');
    void Promise.all([
      workspace.from('invoice_drafts').select('id,currency').eq('owner_id', owner).in('id', list).abortSignal(controller.signal),
      workspace.from('invoice_draft_snapshots').select(DRAFT_SUMMARY).eq('owner_id', owner).in('draft_id', list).abortSignal(controller.signal),
    ]).then(([drafts, documents]) => {
      if (controller.signal.aborted || drafts.error || documents.error) return;
      const rows: unknown[] = drafts.data ?? [], named: unknown[] = documents.data ?? [];
      const summaries = new Map(named.filter(isObject).map(row => [row.draft_id, draftSummary(row)]));
      const next = new Map<string, ScheduleSource>();
      for (const row of rows) {
        if (!isObject(row) || typeof row.id !== 'string' || !isDraftCurrency(row.currency)) continue;
        const summary = summaries.get(row.id), {currency} = row;
        next.set(row.id, {currency, ...(summary && {summary})});
      }
      setFound(next);
    }).catch(() => undefined);
    return () => controller.abort();
  }, [owner, wanted]);
  return found;
}
