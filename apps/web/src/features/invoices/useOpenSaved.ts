import {useEffect, useRef, useState} from 'react';
import {draftFailure, loadListedDraft} from '../../lib/cloudDrafts';
import type {Draft} from '../../lib/draft';
import {copyOf} from './draftText';

/** Fetches the whole invoice behind a row, one at a time, before the editor opens it or a copy of it. */
export function useOpenSaved(owner: string, onOpenSaved: (draft: Draft) => void) {
  const [opening, setOpening] = useState('');
  const [message, setMessage] = useState('');
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), [owner]);

  async function load(id: string, ready: (draft: Draft) => Draft) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setOpening(id);
    setMessage('');
    try {
      const complete = await loadListedDraft(owner, id, controller.signal);
      if (controller.signal.aborted) return;
      if (complete) onOpenSaved(ready(complete));
      else setMessage('This invoice can’t be opened. It keeps only prices.');
    } catch (error) {
      if (!controller.signal.aborted) setMessage(draftFailure(error));
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setOpening('');
    }
  }
  return {
    /** The id of the invoice that is on its way, or nothing. */
    opening, message,
    open: (id: string) => void load(id, draft => draft),
    duplicate: (id: string) => void load(id, draft => copyOf(draft, draft.snapshot ?? {})),
  };
}
