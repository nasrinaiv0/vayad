import {useEffect, useState} from 'react';
import {engrave} from './logoLines';

/** A logo ready for the page: without empty edges, with its lines in white for tinting. `light` needs a dark ground.
 * A long logo is mostly words, which would read as text behind the title, so it has no lines. */
export interface LogoMark { logo: string; lines: string | null; light: boolean }

const OPAQUE = 250, ALIKE = 24, GAIN = 3, LIGHT = 200, FAINT = 24, LONG = 2.2;

/** The one colour behind the logo, when it fills the corners or the middle of every side. */
function backing(data: Uint8ClampedArray, width: number, height: number): [number, number, number] | null {
  const right = width - 1, bottom = height - 1, midX = width >> 1, midY = height >> 1;
  const sets = [[[0, 0], [right, 0], [0, bottom], [right, bottom]], [[midX, 0], [midX, bottom], [0, midY], [right, midY]]];
  for (const spots of sets) {
    const colours = spots.map(([x = 0, y = 0]) => data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4));
    const [first] = colours;
    if (first && colours.every(c => (c[3] ?? 0) >= OPAQUE && [0, 1, 2].every(i => Math.abs((c[i] ?? 0) - (first[i] ?? 0)) <= ALIKE))) {
      return [first[0] ?? 0, first[1] ?? 0, first[2] ?? 0];
    }
  }
  return null;
}

interface Trace { light: boolean; left: number; top: number; width: number; height: number }

/** Where the logo is: its transparency, or whatever differs from the colour behind it. Same rule as `read_logo` in design_art.py. */
function trace({data, width, height}: ImageData): Trace {
  const behind = backing(data, width, height);
  let sum = 0, count = 0, left = width, top = height, right = -1, bottom = -1;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i] ?? 0, g = data[i + 1] ?? 0, b = data[i + 2] ?? 0, a = data[i + 3] ?? 0;
    if (a >= 128) { sum += r * 0.299 + g * 0.587 + b * 0.114; count++; }
    const shape = (behind ? Math.min(255, Math.max(Math.abs(r - behind[0]), Math.abs(g - behind[1]), Math.abs(b - behind[2])) * GAIN) : 255) * a / 255;
    // A coloured tile keeps its edges. Empty or white space around a logo doesn't count towards its size.
    if (behind && Math.min(...behind) < 235 ? a >= FAINT : shape >= FAINT) {
      const x = i / 4 % width, y = Math.floor(i / 4 / width);
      left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
    }
  }
  const area = right < 0 ? {left: 0, top: 0, width, height} : {left, top, width: right - left + 1, height: bottom - top + 1};
  return {light: !behind && count > 0 && sum / count > LIGHT, ...area};
}

const saved = (canvas: HTMLCanvasElement) => new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));

function cut(source: CanvasImageSource, {left, top, width, height}: Trace): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d')?.drawImage(source, left, top, width, height, 0, 0, width, height);
  return canvas;
}

async function read(url: string): Promise<{logo: Blob; lines: Blob | null; light: boolean} | null> {
  const image = new Image();
  image.src = url;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext('2d', {willReadFrequently: true});
  if (!context || !canvas.width || !canvas.height) return null;
  context.drawImage(image, 0, 0);
  const found = trace(context.getImageData(0, 0, canvas.width, canvas.height));
  const long = found.width > found.height * LONG || found.height > found.width * LONG * 1.5;
  const drawing = long ? null : engrave(image, found, found.light);
  const [logo, lines] = await Promise.all([saved(cut(image, found)), drawing && saved(drawing)]);
  return logo && {logo, lines, light: found.light};
}

/** Reads the logo in the browser. Until it is ready, or if it can't be read, the page prints without the faint mark. */
export function useLogoMark(url: string | null): LogoMark | null {
  const [mark, setMark] = useState<(LogoMark & {url: string}) | null>(null);
  useEffect(() => {
    if (!url) return undefined;
    let live = true;
    const made: string[] = [];
    const share = (blob: Blob) => { const link = URL.createObjectURL(blob); made.push(link); return link; };
    read(url).then(result => {
      if (!live || !result) return;
      setMark({url, logo: share(result.logo), lines: result.lines && share(result.lines), light: result.light});
    }).catch(() => { /* the logo itself still prints */ });
    return () => { live = false; made.forEach(URL.revokeObjectURL); };
  }, [url]);
  return mark && mark.url === url ? mark : null;
}
