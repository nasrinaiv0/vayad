import {useEffect, useState} from 'react';
import {contrast} from './spec';

/**
 * How a logo sits on a premium design. The mark itself is never redrawn or recoloured:
 * - direct: the logo stands on the band with a soft depth shadow (good contrast).
 * - halo: a paper-coloured glow that follows the logo's own outline lifts it off a band it would blend into.
 * - seal: an opaque, photo-like logo keeps every pixel on a feathered plate that fades into the band.
 */
export type LogoPlacement = 'direct' | 'halo' | 'seal';
export interface BlendedLogo {src: string; placement: LogoPlacement}

interface Analysis {src: string; shaped: boolean; colour: string}

const MAX_SIDE = 512;
const UNIFORM = 28;      // a flat background varies less than this per channel
const SOFT_EDGE = 26;    // fully clear below this distance from the background colour
const REACH = 64;        // anti-aliased edge pixels fade out up to this distance
const CACHE_SIZE = 8;
// Cut-outs are object URLs (the production CSP allows blob: images, never data:). Old entries are released.
const cache = new Map<string, Promise<Analysis>>();
function remember(src: string, job: Promise<Analysis>) {
  cache.set(src, job);
  while (cache.size > CACHE_SIZE) {
    const [oldest, stale] = cache.entries().next().value as [string, Promise<Analysis>];
    cache.delete(oldest);
    void stale.then(a => { if (a.src !== oldest && a.src.startsWith('blob:')) URL.revokeObjectURL(a.src); }).catch(() => undefined);
  }
}
const toBlobUrl = (canvas: HTMLCanvasElement) => new Promise<string | null>(resolve =>
  canvas.toBlob(blob => resolve(blob ? URL.createObjectURL(blob) : null), 'image/png'));

const hex = (r: number, g: number, b: number) => '#' + [r, g, b].map(v => Math.round(v).toString(16).padStart(2, '0')).join('');

function load(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Logo could not be read'));
    image.src = src;
  });
}

/**
 * Remove only a flat background that touches the image's edges (flood fill from the border), so a
 * mark with its own white interior keeps it. Every pixel of the mark keeps its exact colour.
 */
async function analyse(src: string): Promise<Analysis> {
  const image = await load(src);
  const scale = Math.min(1, MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
  const w = Math.max(1, Math.round(image.naturalWidth * scale)), h = Math.max(1, Math.round(image.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d', {willReadFrequently: true});
  if (!ctx) return {src, shaped: false, colour: '#000000'};
  ctx.drawImage(image, 0, 0, w, h);
  const pixels = ctx.getImageData(0, 0, w, h);
  const d = pixels.data;
  const border: number[] = [];
  for (let x = 0; x < w; x++) border.push(x, (h - 1) * w + x);
  for (let y = 1; y < h - 1; y++) border.push(y * w, y * w + w - 1);

  const alreadyTransparent = border.filter(i => d[i * 4 + 3]! < 200).length / border.length > 0.3;
  let shaped = alreadyTransparent;
  if (!alreadyTransparent) {
    const channel = (c: number) => border.map(i => d[i * 4 + c]!).sort((a, b) => a - b)[border.length >> 1]!;
    const bg = [channel(0), channel(1), channel(2)] as const;
    const distance = (i: number) => Math.max(Math.abs(d[i * 4]! - bg[0]), Math.abs(d[i * 4 + 1]! - bg[1]), Math.abs(d[i * 4 + 2]! - bg[2]));
    const flat = border.filter(i => distance(i) <= UNIFORM).length / border.length >= 0.9;
    if (flat) {
      const seen = new Uint8Array(w * h);
      const queue: number[] = border.filter(i => distance(i) <= REACH);
      queue.forEach(i => { seen[i] = 1; });
      while (queue.length) {
        const i = queue.pop()!;
        const dist = distance(i);
        // Soft, anti-aliased cut: clear the background, fade only its blended edge pixels.
        d[i * 4 + 3] = dist <= SOFT_EDGE ? 0 : Math.min(d[i * 4 + 3]!, Math.round(255 * (dist - SOFT_EDGE) / (REACH - SOFT_EDGE)));
        if (dist > SOFT_EDGE) continue;
        const x = i % w, y = (i / w) | 0;
        for (const n of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
          if (n >= 0 && !seen[n] && distance(n) <= REACH) { seen[n] = 1; queue.push(n); }
        }
      }
      ctx.putImageData(pixels, 0, 0);
      shaped = true;
    }
  }
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < d.length; i += 16) {
    if (d[i + 3]! < 128) continue;
    r += d[i]!; g += d[i + 1]!; b += d[i + 2]!; n++;
  }
  const colour = n ? hex(r / n, g / n, b / n) : '#000000';
  const cut = shaped && !alreadyTransparent ? await toBlobUrl(canvas) : null;
  return {src: cut ?? src, shaped: shaped && (alreadyTransparent || cut !== null), colour};
}

/** The logo prepared for a band colour. Returns null until it is ready (the plain logo shows meanwhile). */
export function useBlendedLogo(src: string | null, band: string): BlendedLogo | null {
  const [state, setState] = useState<{key: string; analysis: Analysis} | null>(null);
  useEffect(() => {
    if (!src) return undefined;
    let live = true;
    let job = cache.get(src);
    if (!job) { job = analyse(src); remember(src, job); }
    job.then(analysis => { if (live) setState({key: src, analysis}); }).catch(() => undefined);
    return () => { live = false; };
  }, [src]);
  if (!src || state?.key !== src) return null;
  const {analysis} = state;
  if (!analysis.shaped) return {src: analysis.src, placement: 'seal'};
  return {src: analysis.src, placement: contrast(analysis.colour, band) >= 2 ? 'direct' : 'halo'};
}

/** A stored data: image (AI artwork) as an object URL, because the production CSP blocks data: images. */
export function useDataImageUrl(value: string | undefined): string | null {
  const [result, setResult] = useState<{value: string; url: string} | null>(null);
  useEffect(() => {
    const match = value ? /^data:(image\/webp);base64,([A-Za-z0-9+/]+=*)$/.exec(value) : null;
    if (!value || !match) return undefined;
    let bytes: Uint8Array<ArrayBuffer>;
    try { bytes = Uint8Array.from(atob(match[2]!), c => c.charCodeAt(0)); } catch { return undefined; }
    const url = URL.createObjectURL(new Blob([bytes], {type: 'image/webp'}));
    setResult({value, url});
    return () => URL.revokeObjectURL(url);
  }, [value]);
  return value && result?.value === value ? result.url : null;
}
