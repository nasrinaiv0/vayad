import {useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent, type RefObject} from 'react';
import {endOf, LENGTH, SCENES, type Scene} from './scenes';
import {createTimeline, type Timeline} from './timeline';
import {useSoundtrack} from './useSoundtrack';

const SWIPE = 44;
type Mode = 'playing' | 'held' | 'winding' | 'still';
interface Shot {index: number; mode: Mode}

const sceneAt = (index: number): Scene => SCENES[index] ?? SCENES[0];

/** One clock for picture, captions and audio. Reduced motion holds a still while the narrator continues. */
export function useFilm(reel: RefObject<HTMLElement | null>, moves: boolean, leaving: boolean, onEnd: () => void) {
  const [{index, mode}, setShot] = useState<Shot>({index: 0, mode: 'playing'});
  const [hidden, setHidden] = useState(document.hidden);
  const [seek, setSeek] = useState(0);
  const clock = useRef<Timeline | null>(null);
  const now = useCallback(() => Math.min(LENGTH, clock.current?.now() ?? 0), []);
  const pace = useCallback((heard?: number) => clock.current?.pace(heard), []);
  const scene = sceneAt(index);
  const paused = mode === 'held' || mode === 'still';
  const active = mode === 'playing' && !hidden && !leaving;
  const sound = useSoundtrack(active, now, pace, seek);
  const running = active && sound.ready;

  useLayoutEffect(() => {
    if (!reel.current) return;
    const film = clock.current = createTimeline(reel.current);
    return () => { film.release(); clock.current = null; };
  }, [reel]);
  const picture = moves && mode !== 'still' ? undefined : scene.still;
  useLayoutEffect(() => {
    const film = clock.current;
    if (!film || mode === 'winding') return;
    if (mode === 'still' && picture !== undefined) film.show(picture);
    else if (running) film.play(picture);
    else film.hold(picture);
  }, [mode, running, picture]);

  // Scene timing must not depend on CSS animation events, including when motion is off.
  useEffect(() => {
    if (!running) return;
    let timer: number;
    const advance = () => {
      const remaining = endOf(scene) - now();
      if (remaining > .02) timer = window.setTimeout(advance, remaining * 1000);
      else if (index === SCENES.length - 1) onEnd();
      else setShot({index: index + 1, mode: 'playing'});
    };
    advance();
    return () => window.clearTimeout(timer);
  }, [index, scene, running, now, onEnd]);

  const go = (to: number) => {
    if (to < 0) return;
    if (to >= SCENES.length) { onEnd(); return; }
    const film = clock.current;
    if (paused || !film) { setShot({index: to, mode: 'still'}); return; }
    if (!moves) {
      film.show(sceneAt(to).start);
      setSeek(value => value + 1);
      setShot({index: to, mode: 'playing'});
      return;
    }
    setShot({index: to, mode: 'winding'});
    film.wind(sceneAt(to).start, () => setShot({index: to, mode: 'playing'}));
  };
  const toggle = () => {
    if (!paused) { setShot({index, mode: 'held'}); return; }
    if (mode === 'still') clock.current?.show(scene.start);
    if (!sound.muted) sound.enable();
    setShot({index, mode: 'playing'});
  };

  const activate = (blocked = sound.needsTap) => {
    if (blocked && !paused) sound.enable();
    else toggle();
  };

  useEffect(() => {
    const onVisibility = () => setHidden(document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);
  useEffect(() => {
    if (leaving) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented) return;
      switch (event.key) {
        case 'Escape': onEnd(); break;
        case 'ArrowRight': go(index + 1); break;
        case 'ArrowLeft': go(index - 1); break;
        case ' ': if (!event.repeat) toggle(); break;
        case 'Enter': if (!event.repeat) activate(); break;
        case 'm': case 'M': if (!event.repeat) sound.toggle(); break;
        default: return;
      }
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const from = useRef<{x: number; y: number; blocked: boolean} | null>(null);
  const press = {
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      if (event.isPrimary && event.button === 0) from.current = {x: event.clientX, y: event.clientY, blocked: sound.needsTap};
    },
    onPointerCancel: () => { from.current = null; },
    onPointerUp: (event: PointerEvent<HTMLElement>) => {
      const begin = from.current;
      from.current = null;
      if (!begin || !event.isPrimary) return;
      const x = event.clientX - begin.x, y = event.clientY - begin.y;
      if (Math.abs(x) > SWIPE && Math.abs(x) > Math.abs(y)) { go(index + (x < 0 ? 1 : -1)); return; }
      if (y < -SWIPE) { onEnd(); return; }
      if (Math.hypot(x, y) > 10) return;
      activate(begin.blocked);
    },
    // A screen reader can send a click without pointer down/up. The click after a real tap
    // has a positive click count and must not toggle playback a second time.
    onClick: (event: MouseEvent<HTMLElement>) => {
      if (event.detail === 0) activate();
    },
  };
  return {index, scene, mode, paused, sound, press} as const;
}
