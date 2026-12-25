import {useEffect, useRef, useState} from 'react';
import {draftFailure, loadListedDraft} from '../../lib/cloudDrafts';
import type {Draft} from '../../lib/draft';
import type {SavedDraft} from '../account/privateWorkspace';

/** Fetches the whole document behind a listed draft, one at a time, before the editor opens it. */
export function useOpenSaved(owner: string, completeEnabled: boolean, onOpenSaved: (draft: SavedDraft, complete: Draft | null) => void) {
  const [opening, setOpening] = useState(false);
  const [message, setMessage] = useState('');
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), [owner]);

  async function open(row: SavedDraft) {
    if (request.current) return;
    if (!completeEnabled) { onOpenSaved(row, null); return; }
    const controller = new AbortController();
    request.current = controller;
    setOpening(true);
    setMessage('');
    try {
      const complete = await loadListedDraft(owner, row.id, controller.signal);
      if (!controller.signal.aborted) onOpenSaved(row, complete);
    } catch (error) {
      if (!controller.signal.aborted) setMessage(draftFailure(error));
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setOpening(false);
    }
  }
  return {opening, message, open: (row: SavedDraft) => void open(row)};
}
