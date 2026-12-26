import {useEffect, useRef, useState} from 'react';
import {setDraftArchived, type SavedDraft} from '../account/privateWorkspace';
import type {Note} from '../automation/UndoNote';

/** Moves saved drafts to the archive and back. A row leaves the list only after the server has said so. */
export function useDraftMoves({owner, archived, onMoved}: {owner: string; archived: boolean; onMoved: () => void}) {
  const [moving, setMoving] = useState(false);
  const [message, setMessage] = useState('');
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [last, setLast] = useState<{note: Note; row: SavedDraft} | null>(null);
  const count = useRef(0);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => { request.current?.abort(); request.current = null; }, [owner]);

  async function put(row: SavedDraft, away: boolean) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setMoving(true);
    setMessage('');
    setLast(null);
    try {
      await setDraftArchived(owner, row.id, away !== archived, controller.signal);
      if (controller.signal.aborted) return;
      setGone(ids => { const next = new Set(ids); if (away) next.add(row.id); else next.delete(row.id); return next; });
      const text = away === archived ? 'Draft restored.' : 'Draft archived. Schedules stay unchanged.';
      setLast({row, note: {id: ++count.current, undo: away, text}});
      onMoved();
    } catch {
      if (controller.signal.aborted) return;
      // The move may have happened although its answer was lost. Read the folder again instead of asking the person to repeat it.
      setMessage('We couldn’t confirm the move. Check the refreshed folders.');
      onMoved();
    } finally {
      if (request.current === controller) request.current = null;
      if (!controller.signal.aborted) setMoving(false);
    }
  }
  return {
    moving, message, gone, note: last?.note,
    move: (row: SavedDraft) => void put(row, true),
    undo: () => { if (last) void put(last.row, false); },
    closeNote: () => setLast(null),
  };
}
