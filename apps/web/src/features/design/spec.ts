import type {components} from '../../schema';

export type TemplateSpec = components['schemas']['TemplateSpec'];
export type DesignSet = components['schemas']['DesignSet'];
export type DesignBrief = components['schemas']['DesignBrief'];
export type DesignCategory = DesignBrief['category'];
export type Palette = TemplateSpec['palette'];
export type Shape = NonNullable<TemplateSpec['shapes']>[number];

const HEX = /^#[0-9a-fA-F]{6}$/;
const PATH = /^[MmLlHhVvCcSsQqTtAaZz0-9.,\s-]+$/;
const LAYOUTS = new Set(['crest', 'banner', 'split', 'frame', 'minimal']);
const ORNAMENTS = new Set(['ribbon', 'deco', 'botanical', 'geometric', 'wave', 'none']);
const ZONES = new Set(['header', 'footer', 'corner_tl', 'corner_br', 'watermark']);
const INKS = new Set(['primary', 'secondary', 'metal', 'paper', 'ink', 'none']);

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const oneOf = (v: unknown, allowed: Set<string>) => typeof v === 'string' && allowed.has(v);

function isShape(v: unknown): v is Shape {
  return isRecord(v) && oneOf(v.zone, ZONES) && typeof v.d === 'string' && v.d.length <= 1200 && PATH.test(v.d)
    && (v.fill === undefined || oneOf(v.fill, INKS)) && (v.stroke === undefined || oneOf(v.stroke, INKS));
}

/** Server output is validated there too; the browser re-checks before anything reaches the page. */
export function isTemplateSpec(v: unknown): v is TemplateSpec {
  if (!isRecord(v) || !isRecord(v.palette) || !isRecord(v.typography)) return false;
  const palette = v.palette;
  return typeof v.name === 'string' && v.name.length <= 32 && oneOf(v.layout, LAYOUTS) && oneOf(v.ornament, ORNAMENTS)
    && ['ink', 'paper', 'primary', 'secondary', 'metal', 'metal_light'].every(k => typeof palette[k] === 'string' && HEX.test(palette[k] as string))
    && (v.shapes === undefined || (Array.isArray(v.shapes) && v.shapes.length <= 24 && v.shapes.every(isShape)));
}

export function isDesignSet(v: unknown): v is DesignSet {
  return isRecord(v) && (v.source === 'openrouter' || v.source === 'built_in') && typeof v.note === 'string'
    && Array.isArray(v.designs) && v.designs.length > 0 && v.designs.every(isTemplateSpec);
}

/* ---- Colour ------------------------------------------------------------------------------------- */

function channels(hex: string): [number, number, number] {
  return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}

export function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map(c => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Text on a band: paper or ink, whichever reads better (never trusted from a generator). */
export const onColour = (band: string, palette: Palette) =>
  contrast(band, palette.paper) >= contrast(band, palette.ink) ? palette.paper : palette.ink;

/** Up to three distinctive colours from a prepared logo, for the design brief. Runs locally. */
export async function logoColours(dataUrl: string): Promise<string[]> {
  if (!dataUrl) return [];
  const image = new Image();
  image.src = dataUrl;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 48;
  const context = canvas.getContext('2d', {willReadFrequently: true});
  if (!context) return [];
  context.drawImage(image, 0, 0, 48, 48);
  const {data} = context.getImageData(0, 0, 48, 48);
  const buckets = new Map<string, {count: number; r: number; g: number; b: number}>();
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b, a] = [data[i]!, data[i + 1]!, data[i + 2]!, data[i + 3]!];
    if (a < 200) continue;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    if (max > 238 && min > 238) continue; // background white
    const key = `${r >> 5}-${g >> 5}-${b >> 5}`;
    const bucket = buckets.get(key) ?? {count: 0, r: 0, g: 0, b: 0};
    buckets.set(key, {count: bucket.count + 1, r: bucket.r + r, g: bucket.g + g, b: bucket.b + b});
  }
  const hex = (n: number) => Math.round(n).toString(16).padStart(2, '0').toUpperCase();
  return [...buckets.values()].sort((x, y) => y.count - x.count).slice(0, 3)
    .map(({count, r, g, b}) => `#${hex(r / count)}${hex(g / count)}${hex(b / count)}`);
}
