import {useCallback, useEffect, useRef} from 'react';
import type {LensMachine, Rgba} from '@moerat/liquid-glass';
import {useGlass, type GlassAttachment} from '../components/ui/glass';

interface Point {x: number; y: number}
export interface DockLens {
  ref: (element: HTMLElement | null) => void;
  /** A finger went down over tab `index`, moved, or left. Positions are in viewport pixels. */
  press: (index: number, at: Point) => void;
  move: (at: Point) => void;
  release: (select: boolean) => void;
}

/**
 * Magnifies like the iOS tab bar: under a finger the highlight lifts into a glass lens that enlarges the icon
 * beneath it, trails the slide on a spring and settles on the chosen tab. At rest nothing changes: the bar, the
 * highlight and the icons are the page's own (owner direction, 23 December). The glass is a separate layer over
 * them with its own copies of the icons, which show only inside the lens.
 */
export function useDockLens(active: number): DockLens {
  const selected = useRef(active);
  const running = useRef<{machine: LensMachine; nav: HTMLElement; wake: () => void} | null>(null);

  const attach = useCallback<GlassAttachment>(({engine, scene, handle, element}) => {
    const nav = element.parentElement;
    if (!nav) return () => undefined;
    nav.dataset.lens = 'on';
    const thumb = nav.querySelector<HTMLElement>('.dock-thumb'), pill = nav.querySelector<HTMLElement>('.dock-pill');
    if (!thumb || !pill) return () => undefined;
    // Each tab's resting place is the highlight's own size, centred on that tab.
    const layout = () => {
      const width = pill.offsetWidth, height = pill.offsetHeight;
      return {
        bar: {x: 0, y: 0, width: nav.offsetWidth, height: nav.offsetHeight},
        segments: [...nav.querySelectorAll('button')].map(tab =>
          ({x: tab.offsetLeft + (tab.offsetWidth - width) / 2, y: (nav.offsetHeight - height) / 2, width, height})),
        dpr: window.devicePixelRatio || 1,
      };
    };
    const first = layout();
    const still = () => scene.reducedMotion || document.documentElement.dataset.motion === 'reduce';
    const machine = engine.createLensMachine(first, selected.current, {profile: 'tabBar', reducedMotion: still});
    handle.update({...BAR, ...engine.lensRoom(first, 'tabBar')});
    let rest = first.bar;
    let theme = scene.appearance, ink = accent(element);
    const wake = () => scene.requestFrame();
    const stop = scene.animate((now, seconds) => {
      const frame = machine.advance(seconds, now);
      if (theme !== scene.appearance) { theme = scene.appearance; ink = accent(element); }
      // The highlight stays the page's own element. It grows with the lens and fills it, so the glass enlarges the
      // icon on its highlight instead of the text scrolling behind the bar.
      const {lens, pill: at, lensAlpha: up} = frame;
      const mix = (from: number, to: number) => from + (to - from) * up;
      const middle = mix(at.x + at.width / 2, lens.x + lens.width / 2);
      thumb.style.setProperty('--pill-x', `${(middle - thumb.offsetLeft - thumb.offsetWidth / 2).toFixed(2)}px`);
      thumb.style.setProperty('--pill-size', `${mix(1, lens.width / at.width).toFixed(3)}, ${mix(1, lens.height / at.height).toFixed(3)}`);
      thumb.style.setProperty('--pill-fill', `${mix(80, 100).toFixed(0)}%`);
      thumb.style.setProperty('--pill-halo', `${mix(0, 100).toFixed(0)}%`);
      // The package lines the icons up with a bar shape, so there is one, unseen.
      const drawnFrame = {...frame, bar: rest, barLight: 0, lensAlpha: Math.max(frame.lensAlpha, READY)};
      handle.setShapes(engine.lensShapes(drawnFrame, {bar: 'capsule', segment: 'capsule', restBar: rest, selectionColor: ink})
        .filter(shape => shape.role !== 'pill').map(shape => shape.role === 'body' ? {...shape, alpha: 0}
          : {...shape, magnify: 1 + frame.lift * ENLARGE}), 'lens');
      return frame.moving;
    }, {movesLayout: false});
    const resized = new ResizeObserver(() => { const next = layout(); rest = next.bar; machine.layout(next); wake(); });
    resized.observe(nav);
    running.current = {machine, nav, wake};
    return () => { running.current = null; resized.disconnect(); stop(); delete nav.dataset.lens; };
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

const BAR = {radius: 'capsule', body: false, labelsInGlass: true} as const;
/** An unseen trace of the lens at rest, so its picture is ready when a finger lands. */
const READY = .002;

/** How much larger an icon is in the middle of a lifted lens. */
const ENLARGE = .34;

/** The selected icon's colour, as the glass wants it: 0 to 1 per channel. */
function accent(layer: HTMLElement): Rgba {
  const [r = 0, g = 0, b = 0] = (getComputedStyle(layer).color.match(/[\d.]+/g) ?? []).map(Number);
  return [r / 255, g / 255, b / 255, 1];
}
