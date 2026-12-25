import {useCallback, useEffect, useRef, useState, type PointerEvent} from 'react';
import {SCENES} from './scenes';

const SWIPE = 44;
/** The left part of the picture steps back, as in any story. */
const BACK_ZONE = .3;

export type Hold = 'none' | 'person' | 'hidden';

/** The scene on the stage and the one before it. `still` shows it finished, for someone who steps through a paused film. */
interface Shot {index: number; from: number; still: boolean}

/** Which scene is on, and every way of moving through them. The scene's own progress bar keeps the time. */
export function useFilm(onEnd: () => void) {
  const [shot, setShot] = useState<Shot>({index: 0, from: 0, still: false});
  const [hold, setHold] = useState<Hold>('none');
  const {index} = shot;
  const last = index === SCENES.length - 1, held = hold === 'person';

  const show = useCallback((to: number) => { if (to >= 0 && to !== index) setShot({index: to, from: index, still: held}); }, [index, held]);
  const next = useCallback(() => { if (last) onEnd(); else show(index + 1); }, [index, last, onEnd, show]);
  const back = useCallback(() => show(index - 1), [index, show]);
  const toggle = () => {
    setHold(now => now === 'none' ? 'person' : 'none');
    setShot(now => now.still ? {...now, still: false} : now);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); onEnd(); }
      else if (event.key === 'ArrowRight') next();
      else if (event.key === 'ArrowLeft') back();
      // Someone moving through the controls by keyboard shouldn't have the scene change under them.
      else if (event.key === 'Tab') setHold('person');
    };
    const onVisibility = () => setHold(now => now === 'person' ? now : document.hidden ? 'hidden' : 'none');
    window.addEventListener('keydown', onKey);
    document.addEventListener('visibilitychange', onVisibility);
    return () => { window.removeEventListener('keydown', onKey); document.removeEventListener('visibilitychange', onVisibility); };
  }, [next, back, onEnd]);

  const from = useRef<{x: number; y: number} | null>(null);
  const press = {
    onPointerDown: (event: PointerEvent<HTMLElement>) => { if (event.isPrimary) from.current = {x: event.clientX, y: event.clientY}; },
    onPointerCancel: () => { from.current = null; },
    onPointerUp: (event: PointerEvent<HTMLElement>) => {
      const start = from.current;
      from.current = null;
      if (!start || !event.isPrimary) return;
      const x = event.clientX - start.x, y = event.clientY - start.y;
      if (Math.abs(x) > SWIPE && Math.abs(x) > Math.abs(y)) { if (x < 0) next(); else back(); return; }
      if (Math.hypot(x, y) > 10) return;
      const box = event.currentTarget.getBoundingClientRect();
      if (event.clientX - box.left < box.width * BACK_ZONE) back(); else next();
    },
  };
  return {...shot, last, hold, next, back, press, toggle} as const;
}
