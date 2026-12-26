import {useCallback, useEffect, useState, type RefObject} from 'react';
import type {TimedMatch} from './collection';

/** The real invoice whose way is shown on the map. It is evidence of one moment, so it goes when the page does. */
export function useTrace(canvas: RefObject<HTMLElement | null>) {
  const [match, setMatch] = useState<TimedMatch>();
  const [epoch, next] = useState(0);
  const clear = useCallback(() => setMatch(undefined), []);
  const expire = useCallback(() => { setMatch(undefined); next(n => n + 1); }, []);
  useEffect(() => {
    // Clear read-only invoice evidence and abort any pending page on hide. Edits to the plan itself stay.
    const hide = () => { if (document.hidden) expire(); };
    window.addEventListener('pagehide', expire);
    document.addEventListener('visibilitychange', hide);
    return () => {
      window.removeEventListener('pagehide', expire);
      document.removeEventListener('visibilitychange', hide);
      // React Activity disconnects effects while preserving the editor. A
      // calendar check from the previous visit must not reappear on return.
      expire();
    };
  }, [expire]);
  const show = (row: TimedMatch) => {
    setMatch(row);
    requestAnimationFrame(() => {
      canvas.current?.focus({preventScroll: true});
      canvas.current?.scrollIntoView({block: 'center'});
    });
  };
  return {match, epoch, clear, expire, show};
}
