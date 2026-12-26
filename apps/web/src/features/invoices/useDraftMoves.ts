import {useEffect, useRef, useState} from 'react';
import {setDraftArchived} from '../account/privateWorkspace';
import type {Note} from '../automation/UndoNote';

const NONE: ReadonlySet<string> = new Set();

/** Moves invoices to the archive and back. A row leaves the list only after the server has said so. */
export function useDraftMoves({owner, archived, onMoved}: {owner: string; archived: boolean; onMoved: () => void}) {
  const [moving, setMoving] = useState(false);
  const [message, setMessage] = useState('');
  // What left one of the two lists has arrived in the other.
  const [left, setLeft] = useState<{archived: boolean; ids: ReadonlySet<string>}>({archived, ids: NONE});
  const gone = left.archived === archived ? left.ids : NONE;
  const [last, setLast] = useState<{note: Note; id: string} | null>(null);
  const count = useRef(0);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => { request.current?.abort(); request.current = null; }, [owner]);

  async function put(id: string, away: boolean) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setMoving(true);
    setMessage('');
    setLast(null);
    try {
      await setDraftArchived(owner, id, away !== archived, controller.signal);
      if (controller.signal.aborted) return;
      setLeft({archived, ids: new Set(away ? [...gone, id] : [...gone].filter(other => other !== id))});
      const text = away === archived ? 'Invoice restored.' : 'Invoice archived. Any planned reminders stop, and a repeating schedule goes on.';
      setLast({id, note: {id: ++count.current, undo: away, text}});
      onMoved();
    } catch {
      if (controller.signal.aborted) return;
      // The move may have happened although its answer was lost. Read the list again instead of asking the person to repeat it.
      setMessage('We couldn’t confirm the move. The list was read again, so check it first.');
      onMoved();
    } finally {
      if (request.current === controller) request.current = null;
      if (!controller.signal.aborted) setMoving(false);
    }
  }
  return {
    moving, message, gone, note: last?.note,
    move: (id: string) => void put(id, true),
    undo: () => { if (last) void put(last.id, false); },
    closeNote: () => setLast(null),
  };
}
