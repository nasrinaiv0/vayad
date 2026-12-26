import {useEffect, useRef, useState} from 'react';
import {draftFailure, loadListedDraft} from '../../lib/cloudDrafts';
import type {Draft} from '../../lib/draft';
import type {SavedDraft} from '../account/privateWorkspace';
import {copyOf} from './draftText';

/** Fetches the whole document behind a listed draft, one at a time, before the editor opens it or a copy of it. */
export function useOpenSaved(owner: string, completeEnabled: boolean, onOpenSaved: (draft: SavedDraft, complete: Draft | null) => void) {
  const [opening, setOpening] = useState(false);
  const [message, setMessage] = useState('');
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), [owner]);

  async function load(row: SavedDraft, ready: (draft: Draft) => Draft) {
    if (request.current) return;
    if (!completeEnabled) { onOpenSaved(row, null); return; }
    const controller = new AbortController();
    request.current = controller;
    setOpening(true);
    setMessage('');
    try {
      const complete = await loadListedDraft(owner, row.id, controller.signal);
      if (!controller.signal.aborted) onOpenSaved(row, complete && ready(complete));
    } catch (error) {
      if (!controller.signal.aborted) setMessage(draftFailure(error));
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setOpening(false);
    }
  }
  return {
    opening, message,
    open: (row: SavedDraft) => void load(row, draft => draft),
    duplicate: (row: SavedDraft) => void load(row, draft => copyOf(draft, draft.snapshot ?? {})),
  };
}
