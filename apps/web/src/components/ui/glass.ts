import {useCallback, useEffect, useRef} from 'react';
import type {GlassScene, GlassSurfaceHandle, SurfaceOptions} from '@moerat/liquid-glass';
import {useGlassAllowed, usePreferences} from '../../lib/preferences';

/**
 * Vayad's liquid glass. One scene draws every glass surface on the GPU, from a copy of the page that never
 * leaves the browser. Text and controls stay ordinary elements above it, so nothing here affects reading,
 * focus or input. Until a surface has its first frame, or where the GPU can't draw it, the stylesheet's
 * plain frost shows instead.
 */
type Engine = typeof import('@moerat/liquid-glass');
/** Adds moving parts to a surface once it can be drawn. Returns what undoes them. */
export type GlassAttachment = (at: {engine: Engine; scene: GlassScene; handle: GlassSurfaceHandle; element: HTMLElement}) => () => void;
interface Surface {options: SurfaceOptions; attach: GlassAttachment | undefined; remove: (() => void) | null}

const surfaces = new Map<HTMLElement, Surface>();
let drawing: {engine: Engine; scene: GlassScene} | null = null;

/**
 * Marks `element` with `data-lg-shown` once the glass is really on the page. The package's own mark comes from its
 * worker, a few frames before the browser shows the picture, and hiding the plain bar then would leave a gap.
 * A canvas drawn elsewhere takes the size of its picture (300 by 150 until then) when that picture arrives.
 */
function markShown(element: HTMLElement): () => void {
  let frame = 0, waited = 0;
  const look = () => {
    const own = element.querySelector(':scope > canvas[data-lg-canvas]') ?? element.previousElementSibling;
    const canvas = own instanceof HTMLCanvasElement ? own : null;
    const arrived = !canvas || canvas.width !== 300 || canvas.height !== 150;
    if (arrived || ++waited > MOST_FRAMES) element.setAttribute('data-lg-shown', '');
    else frame = requestAnimationFrame(look);
  };
  const entered = new MutationObserver(() => {
    if (!element.hasAttribute('data-lg-entered')) return;
    entered.disconnect();
    look();
  });
  entered.observe(element, {attributeFilter: ['data-lg-entered']});
  return () => { entered.disconnect(); cancelAnimationFrame(frame); element.removeAttribute('data-lg-shown'); };
}
const MOST_FRAMES = 120;

function connect(element: HTMLElement, options: SurfaceOptions, attach: GlassAttachment | undefined) {
  if (!drawing) { surfaces.set(element, {options, attach, remove: null}); return; }
  const handle = drawing.scene.addSurface(element, options);
  const unmark = markShown(element);
  const detach = attach?.({...drawing, handle, element});
  surfaces.set(element, {options, attach, remove: () => { detach?.(); unmark(); handle.remove(); }});
}
function disconnect(element: HTMLElement) {
  surfaces.get(element)?.remove?.();
  surfaces.delete(element);
}

/** Drawing glass without a real graphics chip would slow the whole page, so those devices keep the plain frost. */
const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|basic render/i;
function hasGraphicsChip(): boolean {
  const context = document.createElement('canvas').getContext('webgl2', {failIfMajorPerformanceCaveat: true});
  if (!context) return false;
  const info = context.getExtension('WEBGL_debug_renderer_info');
  const name: unknown = context.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : context.RENDERER);
  context.getExtension('WEBGL_lose_context')?.loseContext();
  return !SOFTWARE.test(String(name));
}

/** Waits until the first screen is loaded and the browser has nothing better to do. Returns what calls it off. */
function whenIdle(start: () => void): () => void {
  let idle = 0, timer = 0;
  const wait = () => {
    if (typeof window.requestIdleCallback === 'function') idle = window.requestIdleCallback(start, {timeout: 3000});
    else timer = window.setTimeout(start, 1200);
  };
  if (document.readyState === 'complete') wait();
  else window.addEventListener('load', wait, {once: true});
  return () => {
    window.removeEventListener('load', wait);
    window.clearTimeout(timer);
    if (idle) window.cancelIdleCallback(idle);
  };
}
/** Someone who asked the browser to save data keeps the plain frost: the engine is a 90 KB extra. */
function savesData(): boolean {
  const {connection}: Navigator & {connection?: {saveData?: boolean}} = navigator;
  return connection?.saveData === true;
}

/** Mounted once by the app: starts the scene when glass is wanted and frees the GPU when it isn't. */
export function useGlassScene() {
  const [{glassClarity, theme}] = usePreferences();
  const on = useGlassAllowed();
  const look = {appearance: theme === 'system' ? 'auto' as const : theme, tintAmount: 1 - glassClarity / 100, adaptive: false};
  const latest = useRef(look);
  latest.current = look;

  useEffect(() => {
    if (!on || savesData()) return undefined;
    let live = true;
    // The engine is a separate download, so it never competes with the first screen.
    const cancel = whenIdle(() => {
      if (!hasGraphicsChip()) return;
      void import('@moerat/liquid-glass').then(engine => {
        if (!live) return;
        drawing = {engine, scene: engine.createGlassScene({root: document.body, ...latest.current})};
        for (const [element, {options, attach}] of [...surfaces]) connect(element, options, attach);
      }, () => undefined);  // Offline or blocked: the plain frost stays.
    });
    return () => {
      live = false;
      cancel();
      surfaces.forEach(surface => { surface.remove?.(); surface.remove = null; });
      drawing?.scene.destroy();
      drawing = null;
    };
  }, [on]);

  useEffect(() => { drawing?.scene.configure(latest.current); }, [look.appearance, look.tintAmount]);
}

/** Glass that carries text: enough of the page's own surface colour that words stay readable over anything. */
export const READABLE = 'var(--glass-tint)';
/**
 * Glass without strokes (owner direction). The engine always draws a lit rim and a hairline and has no setting for
 * them, so the stylesheet clips that edge off the picture (`canvas[data-lg-canvas]` in shell.css). It relies on
 * these two values: plain round corners that match `border-radius`, and a known margin around the element.
 */
export const PLAIN_GLASS = {tint: READABLE, smoothing: 0, bleed: 8} as const satisfies SurfaceOptions;

/** Makes the element this ref is given to a piece of glass. Neither argument may change between renders. */
export function useGlass(options: SurfaceOptions, attach?: GlassAttachment): (element: HTMLElement | null) => void {
  const fixed = useRef({options, attach});
  const current = useRef<HTMLElement | null>(null);
  return useCallback((element: HTMLElement | null) => {
    if (current.current) disconnect(current.current);
    current.current = element;
    if (element) connect(element, fixed.current.options, fixed.current.attach);
  }, []);
}
