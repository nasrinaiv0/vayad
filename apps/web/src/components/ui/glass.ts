import {useCallback, useEffect, useRef, useSyncExternalStore} from 'react';
import type {GlassScene, GlassSurfaceHandle, SurfaceOptions} from '@moerat/liquid-glass';
import {usePreferences} from '../../lib/preferences';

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

function connect(element: HTMLElement, options: SurfaceOptions, attach: GlassAttachment | undefined) {
  if (!drawing) { surfaces.set(element, {options, attach, remove: null}); return; }
  const handle = drawing.scene.addSurface(element, options);
  const detach = attach?.({...drawing, handle, element});
  surfaces.set(element, {options, attach, remove: () => { detach?.(); handle.remove(); }});
}
function disconnect(element: HTMLElement) {
  surfaces.get(element)?.remove?.();
  surfaces.delete(element);
}

const LESS_TRANSPARENCY = '(prefers-reduced-transparency: reduce), (forced-colors: active)';
function subscribe(changed: () => void) {
  const query = matchMedia(LESS_TRANSPARENCY);
  query.addEventListener('change', changed);
  return () => query.removeEventListener('change', changed);
}
const lessTransparency = () => matchMedia(LESS_TRANSPARENCY).matches;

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

/** Mounted once by the app: starts the scene when glass is wanted and frees the GPU when it isn't. */
export function useGlassScene() {
  const [{glass, glassClarity, theme}] = usePreferences();
  const plain = useSyncExternalStore(subscribe, lessTransparency);
  const on = glass && !plain;
  const look = {appearance: theme === 'system' ? 'auto' as const : theme, tintAmount: 1 - glassClarity / 100, adaptive: false};
  const latest = useRef(look);
  latest.current = look;

  useEffect(() => {
    if (!on || !hasGraphicsChip()) return undefined;
    let live = true;
    // The engine is a separate download, so the first screen never waits for it.
    void import('@moerat/liquid-glass').then(engine => {
      if (!live) return;
      drawing = {engine, scene: engine.createGlassScene({root: document.body, ...latest.current})};
      for (const [element, {options, attach}] of [...surfaces]) connect(element, options, attach);
    }, () => undefined);  // Offline or blocked: the plain frost stays.
    return () => {
      live = false;
      surfaces.forEach(surface => { surface.remove?.(); surface.remove = null; });
      drawing?.scene.destroy();
      drawing = null;
    };
  }, [on]);

  useEffect(() => { drawing?.scene.configure(latest.current); }, [look.appearance, look.tintAmount]);
}

/** Glass that carries text: enough of the page's own surface colour that words stay readable over anything. */
export const READABLE = 'var(--glass-tint)';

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
