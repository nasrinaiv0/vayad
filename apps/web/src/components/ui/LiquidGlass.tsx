import {useCallback, useEffect, useId, useState, type ReactNode} from 'react';
import {usePreferences} from '../../lib/preferences';

/**
 * Vayad's liquid glass. Same controls as the owner's liquid-glass reference (radius 30, refraction 100,
 * dispersion 63, highlight 100, blur 0), rendered locally: no third-party script, no WebGL context and
 * no image URL outside the page (the edge map is a blob: URL, which the production CSP allows).
 *
 * A real lens bends light most at its rounded edge, so the displacement map is built from the shape's
 * signed distance field: neutral in the middle, pulling content inward across the bezel. Red, green and
 * blue bend by slightly different amounts (dispersion). There is no rim; the highlight is a CSS sheen.
 */
export const LENS = {radius: 30, refraction: 100, dispersion: 63, highlight: 100, blur: 0} as const;

/** Chromium alone renders SVG filters inside backdrop-filter; elsewhere the surfaces keep plain glass. */
export const lensSupported = typeof navigator !== 'undefined' && 'userAgentData' in navigator
  && typeof CSS !== 'undefined' && CSS.supports('backdrop-filter', 'url(#a) blur(1px)');

const MAX_MAPS = 32;
const maps = new Map<string, Promise<string | null>>();

/** Rounded-rectangle edge map for a w×h element: R/G encode an inward pull that grows toward the rim. */
function edgeMap(w: number, h: number, radius: number): Promise<string | null> {
  const key = `${w}x${h}x${radius}`;
  const cached = maps.get(key);
  if (cached) return cached;
  const job = new Promise<string | null>(resolve => {
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) { resolve(null); return; }
    const r = Math.min(radius, w / 2, h / 2);
    const bezel = Math.max(4, Math.min(r * 1.15, h / 2, w / 2));
    const sdf = (x: number, y: number) => {
      const qx = Math.abs(x - w / 2) - (w / 2 - r), qy = Math.abs(y - h / 2) - (h / 2 - r);
      return Math.min(Math.max(qx, qy), 0) + Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) - r;
    };
    const image = ctx.createImageData(w, h);
    const d = image.data;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const inside = -sdf(x + .5, y + .5);
        let red = 128, green = 128;
        if (inside > 0 && inside < bezel) {
          const gx = sdf(x + 1.5, y + .5) - sdf(x - .5, y + .5), gy = sdf(x + .5, y + 1.5) - sdf(x + .5, y - .5);
          const length = Math.hypot(gx, gy) || 1;
          // A convex profile: barely any bend in the flat centre, rising steeply into the curved rim.
          const pull = Math.pow(1 - inside / bezel, 3);
          red = 128 - (gx / length) * pull * 127;
          green = 128 - (gy / length) * pull * 127;
        }
        d[i] = red; d[i + 1] = green; d[i + 2] = 128; d[i + 3] = 255;
      }
    }
    ctx.putImageData(image, 0, 0);
    canvas.toBlob(blob => resolve(blob ? URL.createObjectURL(blob) : null), 'image/png');
  });
  maps.set(key, job);
  while (maps.size > MAX_MAPS) {
    const [oldest, stale] = maps.entries().next().value as [string, Promise<string | null>];
    maps.delete(oldest);
    void stale.then(url => { if (url) URL.revokeObjectURL(url); });
  }
  return job;
}

/**
 * Give an element the lens. Returns the filter markup to render beside it; once the edge map is ready
 * the element gets `--lens: url(#…)`, which the stylesheet folds into its backdrop-filter. Without
 * support, or before the map exists, `--lens` stays unset and the plain glass applies.
 */
export function useLiquidGlass(radius: number = LENS.radius): [(element: HTMLElement | null) => void, ReactNode] {
  const id = 'lens' + useId().replace(/[^a-zA-Z0-9]/g, '');
  // Strength comes from Settings → Liquid Glass (default 100%, the owner's lens).
  const [prefs] = usePreferences();
  // A callback ref, so an element that mounts later (an opened menu) still gets its lens.
  const [element, setElement] = useState<HTMLElement | null>(null);
  const attach = useCallback((node: HTMLElement | null) => setElement(node), []);
  const [size, setSize] = useState<{w: number; h: number} | null>(null);
  const [href, setHref] = useState<string | null>(null);

  useEffect(() => {
    if (!lensSupported || !element) { setSize(null); return undefined; }
    const measure = () => {
      const w = Math.round(element.offsetWidth), h = Math.round(element.offsetHeight);
      setSize(old => old && old.w === w && old.h === h ? old : w > 0 && h > 0 ? {w, h} : null);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);

  useEffect(() => {
    if (!size) return undefined;
    let live = true;
    void edgeMap(size.w, size.h, radius).then(url => { if (live) setHref(url); });
    return () => { live = false; };
  }, [size, radius]);

  const off = prefs.refraction === 0;
  useEffect(() => {
    if (!element || !href || off) return undefined;
    element.style.setProperty('--lens', `url(#${id})`);
    return () => { element.style.removeProperty('--lens'); };
  }, [element, href, id, off]);

  if (!lensSupported || !size || !href || off) return [attach, null];
  const bezel = Math.max(4, Math.min(Math.min(radius, size.w / 2, size.h / 2) * 1.15, size.h / 2, size.w / 2));
  // 100% is the full lens: content at the rim is pulled in by the whole bezel width.
  const scale = (prefs.refraction / 100) * bezel;
  const spread = 0.12 * (LENS.dispersion / 100);
  const channel = (name: string, k: number, matrix: string) => <>
    <feDisplacementMap in="SourceGraphic" in2="map" scale={scale * k} xChannelSelector="R" yChannelSelector="G" result={'d' + name}/>
    <feColorMatrix in={'d' + name} values={matrix} result={name}/>
  </>;
  return [attach, <svg className="lens-defs" aria-hidden="true" focusable="false" width="0" height="0">
    <filter id={id} x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
      <feImage href={href} x="0" y="0" width={size.w} height={size.h} preserveAspectRatio="none" result="map"/>
      {channel('r', 1 + spread, '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0')}
      {channel('g', 1, '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0')}
      {channel('b', 1 - spread, '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0')}
      <feComposite in="r" in2="g" operator="arithmetic" k2="1" k3="1" result="rg"/>
      <feComposite in="rg" in2="b" operator="arithmetic" k2="1" k3="1"/>
    </filter>
  </svg>];
}
