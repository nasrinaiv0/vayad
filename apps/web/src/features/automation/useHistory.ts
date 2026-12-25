import {useCallback, useEffect, useState} from 'react';

export interface Timeline<T> { past: readonly T[]; now: T; future: readonly T[] }
export const startOf = <T,>(now: T): Timeline<T> => ({past: [], now, future: []});
const LIMIT = 50;

/** One value with undo and redo. `reset` starts over, for example after opening another saved plan. */
export function useHistory<T>(initial: () => Timeline<T>) {
  const [steps, set] = useState(initial);
  const change = useCallback((next: T) => set(s => ({past: [...s.past.slice(1 - LIMIT), s.now], now: next, future: []})), []);
  const reset = useCallback((next: T) => set(startOf(next)), []);
  const undo = useCallback(() => set(s => s.past.length ? {past: s.past.slice(0, -1), now: s.past.at(-1)!, future: [s.now, ...s.future]} : s), []);
  const redo = useCallback(() => set(s => s.future.length ? {past: [...s.past, s.now], now: s.future[0]!, future: s.future.slice(1)} : s), []);
  return {steps, now: steps.now, change, reset, undo, redo, canUndo: steps.past.length > 0, canRedo: steps.future.length > 0};
}

const TYPING = 'input, textarea, select, [contenteditable]';

/** Cmd/Ctrl+Z on the page itself. In a text field or a sheet the keys keep their usual meaning. */
export function useUndoKeys(undo: () => void, redo: () => void) {
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.defaultPrevented) return;
      const key = event.key.toLowerCase();
      if (key !== 'z' && !(key === 'y' && event.ctrlKey)) return;
      if (event.target instanceof Element && event.target.closest(TYPING) || document.querySelector('dialog[open]')) return;
      event.preventDefault();
      if (key === 'y' || event.shiftKey) redo();
      else undo();
    };
    document.addEventListener('keydown', press);
    return () => document.removeEventListener('keydown', press);
  }, [undo, redo]);
}
