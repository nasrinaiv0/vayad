import {useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type RefObject} from 'react';
import {LENGTH, SCENES, type Scene} from './scenes';
import {createTimeline, type Timeline} from './timeline';

const SWIPE = 44;
/** The left part of the picture steps back, as in any story. */
const BACK_ZONE = .3;

/**
 * `waiting` for someone to start it, `playing`, `held` in the middle, `winding` to another scene, or `still`: one
 * finished picture for each scene, for someone who steps through a held film or asked for less motion.
 */
export type Mode = 'waiting' | 'playing' | 'held' | 'winding' | 'still';
interface Shot {index: number; mode: Mode}

const sceneAt = (index: number): Scene => SCENES[index] ?? SCENES[0];
const last = SCENES.length - 1;

/** Which scene is on, and every way of moving through them. */
export function useFilm(reel: RefObject<HTMLElement | null>, moves: boolean, onEnd: () => void) {
  const [{index, mode}, setShot] = useState<Shot>({index: 0, mode: moves ? 'waiting' : 'still'});
  const [hidden, setHidden] = useState(document.hidden);
  const clock = useRef<Timeline | null>(null);

  useLayoutEffect(() => {
    if (!reel.current) return undefined;
    clock.current = createTimeline(reel.current);
    return () => { clock.current?.release(); clock.current = null; };
  }, [reel]);
  // The clock follows what the film should be doing. While it plays, a new scene is nothing it has to know about.
  const picture = mode === 'still' ? sceneAt(index).still : null;
  useLayoutEffect(() => {
    const film = clock.current;
    if (!film || mode === 'winding') return;
    if (picture !== null) film.show(picture);
    else if (mode === 'playing' && !hidden) film.play();
    else film.hold();
  }, [mode, picture, hidden]);

  const start = useCallback(() => setShot(shot => shot.mode === 'waiting' ? {...shot, mode: 'playing'} : shot), []);
  const go = useCallback((to: number) => {
    if (to < 0) return;
    if (to > last) { onEnd(); return; }
    const film = clock.current;
    if (!moves || mode === 'held' || mode === 'still' || !film) { setShot({index: to, mode: 'still'}); return; }
    setShot({index: to, mode: 'winding'});
    film.wind(sceneAt(to).start, () => setShot({index: to, mode: 'playing'}));
  }, [mode, moves, onEnd]);
  const next = useCallback(() => { if (mode === 'waiting') start(); else go(index + 1); }, [go, index, mode, start]);
  const back = useCallback(() => { if (mode !== 'waiting') go(index - 1); }, [go, index, mode]);
  const pause = useCallback(() => setShot(shot => shot.mode === 'playing' || shot.mode === 'winding' ? {...shot, mode: 'held'} : shot), []);
  const play = () => {
    // A finished picture has nothing left to show, so its scene starts again.
    if (mode === 'still') clock.current?.show(sceneAt(index).start);
    setShot({index, mode: 'playing'});
  };
  /** The next scene's bar started to fill, or the last one is full. */
  const onScene = (at: number) => setShot(shot => shot.mode === 'playing' && at > shot.index ? {...shot, index: at} : shot);
  const onLast = () => { if (mode === 'playing') onEnd(); };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); onEnd(); }
      else if (event.key === 'ArrowRight') next();
      else if (event.key === 'ArrowLeft') back();
      // Someone moving through the controls by keyboard shouldn't have the scene change under them.
      else if (event.key === 'Tab') pause();
    };
    const onVisibility = () => setHidden(document.hidden);
    window.addEventListener('keydown', onKey);
    document.addEventListener('visibilitychange', onVisibility);
    return () => { window.removeEventListener('keydown', onKey); document.removeEventListener('visibilitychange', onVisibility); };
  }, [next, back, pause, onEnd]);

  const from = useRef<{x: number; y: number} | null>(null);
  const press = {
    onPointerDown: (event: PointerEvent<HTMLElement>) => { if (event.isPrimary) from.current = {x: event.clientX, y: event.clientY}; },
    onPointerCancel: () => { from.current = null; },
    onPointerUp: (event: PointerEvent<HTMLElement>) => {
      const begin = from.current;
      from.current = null;
      if (!begin || !event.isPrimary || mode === 'waiting') return;
      const x = event.clientX - begin.x, y = event.clientY - begin.y;
      if (Math.abs(x) > SWIPE && Math.abs(x) > Math.abs(y)) { if (x < 0) next(); else back(); return; }
      if (Math.hypot(x, y) > 10) return;
      const box = event.currentTarget.getBoundingClientRect();
      if (event.clientX - box.left < box.width * BACK_ZONE) back(); else next();
    },
  };
  const now = useCallback(() => Math.min(LENGTH, clock.current?.now() ?? 0), []);
  return {index, scene: sceneAt(index), mode, hidden, last: index === last, now, start, next, back, pause, play, press, onScene, onLast} as const;
}
