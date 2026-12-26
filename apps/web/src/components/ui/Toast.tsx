import {createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {CircleCheck, Info, TriangleExclamationPoint, Undo2, X} from 'lucide-react';
import {useBarInset} from '../../lib/useBarInset';
import {Icon} from './primitives';
import {useTopDialog} from './useModalDialog';

type Tone = 'success' | 'info' | 'error';
interface ToastItem { id: number; message: string; tone: Tone; undo: (() => void) | undefined; leaving: boolean }
type Show = (message: string, tone?: Tone, undo?: () => void) => void;

const ToastContext = createContext<Show>(() => undefined);
const LIFETIME = 5000;
/** How long a message with Undo stays. The change itself has to wait at least as long. */
export const UNDO_MS = 8000;
const EXIT = 220;

/** Short messages about something that just happened. A confirmation leaves by itself; an error stays until it is closed. */
export function ToastProvider({children}: {children: ReactNode}) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const next = useRef(1);
  const dialog = useTopDialog();
  // An error can stay for a while, so the page starts below it instead of behind it.
  const [errors, setErrors] = useState<HTMLDivElement | null>(null);
  useBarInset('--error-h', [errors]);
  const leave = useCallback((id: number) => {
    setItems(list => list.map(t => t.id === id ? {...t, leaving: true} : t));
    window.setTimeout(() => setItems(list => list.filter(t => t.id !== id)), EXIT);
  }, []);
  const show = useCallback<Show>((message, tone = 'success', undo) => {
    const id = next.current++;
    // The same message again replaces the first, so a repeated failure is read out again but not piled up.
    setItems(list => [...list.filter(t => t.message !== message).slice(-2), {id, message, tone, undo, leaving: false}]);
    if (tone !== 'error') window.setTimeout(() => leave(id), undo ? UNDO_MS : LIFETIME);
  }, [leave]);
  const value = useMemo(() => show, [show]);
  const messages = <div className="toasts">
    {/* A sheet may have a status line of its own, so there this is only a live region. */}
    <div role={dialog ? undefined : 'status'} aria-live="polite">{items.filter(t => t.tone !== 'error').map(t => <div key={t.id} className={'toast toast-' + t.tone + (t.leaving ? ' leaving' : '')}>
      <Icon as={t.tone === 'success' ? CircleCheck : Info} size={18}/><span>{t.message}</span>
      {t.undo && <button type="button" className="toast-undo" onClick={() => { leave(t.id); t.undo?.(); }}><Icon as={Undo2} size={16}/>Undo</button>}
    </div>)}</div>
    <div ref={setErrors}>{items.filter(t => t.tone === 'error').map(t => <div key={t.id} role="alert" className={'toast toast-error' + (t.leaving ? ' leaving' : '')}>
      <Icon as={TriangleExclamationPoint} size={18}/><span>{t.message}</span>
      <button type="button" aria-label="Dismiss" onClick={() => leave(t.id)}><Icon as={X} size={18}/></button>
    </div>)}</div>
  </div>;
  return <ToastContext.Provider value={value}>
    {children}
    {/* Everything outside an open dialog is inert, so a message has to be inside it to be seen, read out and closed. */}
    {dialog ? createPortal(messages, dialog) : messages}
  </ToastContext.Provider>;
}

export function useToast() {
  return useContext(ToastContext);
}
