import {useCallback, useEffect, useRef} from 'react';
import type {LensMachine, Rgba} from '@moerat/liquid-glass';
import {READABLE, useGlass, type GlassAttachment} from '../components/ui/glass';

interface Point {x: number; y: number}
export interface DockLens {
  ref: (element: HTMLElement | null) => void;
  /** A finger went down over tab `index`, moved, or left. Positions are in viewport pixels. */
  press: (index: number, at: Point) => void;
  move: (at: Point) => void;
  release: (select: boolean) => void;
}

/** Space between the resting selection and the bar around it. */
const INSET = 4;

/**
 * The dock's selection drawn like the iOS tab bar: a quiet capsule at rest that lifts into a lens under a finger,
 * magnifies the icon beneath it, trails the slide on a spring and settles on the chosen tab. The buttons stay
 * ordinary elements; only the picture of them is in the glass. Without drawn glass the stylesheet's pill is used.
 */
export function useDockLens(active: number): DockLens {
  const selected = useRef(active);
  const running = useRef<{machine: LensMachine; nav: HTMLElement; wake: () => void} | null>(null);

  const attach = useCallback<GlassAttachment>(({engine, scene, handle, element: nav}) => {
    const layout = () => ({
      bar: {x: 0, y: 0, width: nav.offsetWidth, height: nav.offsetHeight},
      segments: [...nav.querySelectorAll('button')].map(tab =>
        ({x: tab.offsetLeft, y: INSET, width: tab.offsetWidth, height: nav.offsetHeight - 2 * INSET})),
      dpr: window.devicePixelRatio || 1,
    });
    const first = layout();
    const still = () => scene.reducedMotion || document.documentElement.dataset.motion === 'reduce';
    const machine = engine.createLensMachine(first, selected.current, {profile: 'tabBar', reducedMotion: still});
    handle.update({...BAR, ...engine.lensRoom(first, 'tabBar')});
    let rest = first.bar;
    let theme = scene.appearance, ink = accent(nav);
    const wake = () => scene.requestFrame();
    const stop = scene.animate((now, seconds) => {
      const frame = machine.advance(seconds, now);
      if (theme !== scene.appearance) { theme = scene.appearance; ink = accent(nav); }
      handle.setShapes(engine.lensShapes(frame, {bar: 'capsule', segment: null, restBar: rest, selectionColor: ink}), 'lens');
      return frame.moving;
    }, {movesLayout: false});
    const resized = new ResizeObserver(() => { const next = layout(); rest = next.bar; machine.layout(next); wake(); });
    resized.observe(nav);
    running.current = {machine, nav, wake};
    return () => { running.current = null; resized.disconnect(); stop(); };
  }, []);

  useEffect(() => {
    selected.current = active;
    const lens = running.current;
    if (!lens || lens.machine.selected === active) return;
    lens.machine.select(active);
    lens.wake();
  }, [active]);

  const inside = (nav: HTMLElement, {x, y}: Point): Point => {
    const box = nav.getBoundingClientRect();
    return {x: x - box.left, y: y - box.top};
  };
  const run = (act: (lens: {machine: LensMachine; nav: HTMLElement}) => void) => {
    if (!running.current) return;
    act(running.current);
    running.current.wake();
  };
  return {
    ref: useGlass(BAR, attach),
    press: useCallback((index, at) => run(({machine, nav}) => machine.press(index, inside(nav, at))), []),
    move: useCallback(at => run(({machine, nav}) => machine.move(inside(nav, at))), []),
    release: useCallback(select => run(({machine}) => machine.release(select)), []),
  };
}

const BAR = {radius: 'capsule', tint: READABLE, labelsInGlass: true} as const;

/** The selected icon's colour, as the glass wants it: 0 to 1 per channel. */
function accent(nav: HTMLElement): Rgba {
  const probe = nav.querySelector('.dock-thumb');
  const [r = 0, g = 0, b = 0] = (probe ? getComputedStyle(probe).color.match(/[\d.]+/g) ?? [] : []).map(Number);
  return [r / 255, g / 255, b / 255, 1];
}
