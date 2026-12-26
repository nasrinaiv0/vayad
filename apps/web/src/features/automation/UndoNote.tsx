import {useEffect} from 'react';
import {Undo2} from 'lucide-react';
import {Icon} from '../../components/ui/primitives';
import './undoNote.css';

export interface Note { id: number; text: string; undo: boolean }
const LIFETIME = 9000;

/**
 * A short message about the last change, with a way back. It leaves after a while; the Undo button
 * under the map stays, so nobody has to be quick.
 */
export function UndoNote({note, onUndo, close}: {note: Note | undefined; onUndo: () => void; close: () => void}) {
  useEffect(() => {
    if (!note) return undefined;
    const timer = window.setTimeout(close, LIFETIME);
    return () => window.clearTimeout(timer);
  }, [note, close]);
  return <div className="undo-note" role="status">
    {note && <div key={note.id} className="toast"><span>{note.text}</span>
      {note.undo && <button type="button" onClick={onUndo}><Icon as={Undo2} size={16}/>Undo</button>}</div>}
  </div>;
}
