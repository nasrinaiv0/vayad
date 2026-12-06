import {createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode} from 'react';
import {CircleCheck, Info, TriangleExclamationPoint} from 'lucide-react';
import {Icon} from './primitives';

type Tone = 'success' | 'info' | 'error';
interface ToastItem { id: number; message: string; tone: Tone; leaving: boolean }

const ToastContext = createContext<(message: string, tone?: Tone) => void>(() => undefined);
const LIFETIME = 2600;
const EXIT = 220;

/** Polite live-region toasts for transient confirmations (copy, save). Never used for errors that need action. */
export function ToastProvider({children}: {children: ReactNode}) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const next = useRef(1);
  const show = useCallback((message: string, tone: Tone = 'success') => {
    const id = next.current++;
    setItems(list => [...list.slice(-2), {id, message, tone, leaving: false}]);
    window.setTimeout(() => setItems(list => list.map(t => t.id === id ? {...t, leaving: true} : t)), LIFETIME);
    window.setTimeout(() => setItems(list => list.filter(t => t.id !== id)), LIFETIME + EXIT);
  }, []);
  const value = useMemo(() => show, [show]);
  return <ToastContext.Provider value={value}>
    {children}
    <div className="toasts" role="status" aria-live="polite">
      {items.map(t => <div key={t.id} className={'toast toast-' + t.tone + (t.leaving ? ' leaving' : '')}>
        <Icon as={t.tone === 'success' ? CircleCheck : t.tone === 'error' ? TriangleExclamationPoint : Info} size={18}/>{t.message}
      </div>)}
    </div>
  </ToastContext.Provider>;
}

export function useToast() {
  return useContext(ToastContext);
}
