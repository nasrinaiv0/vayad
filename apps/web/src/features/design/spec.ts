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
const DISPLAYS = new Set(['cinzel', 'playfair', 'nunito']);
const LABELS = new Set(['upper', 'title']);
const TRACKING = new Set(['wide', 'normal']);
const HEADERS = new Set(['full', 'angled', 'arched', 'none']);
const TABLES = new Set(['solid', 'metal', 'outline', 'minimal']);
const TOTALS = new Set(['bar', 'ribbon', 'boxed']);
const FOOTERS = new Set(['full', 'angled', 'wave', 'line']);
const BACKDROPS = new Set(['none', 'soft']);
const CLOSINGS = new Set(['business', 'trust', 'partnership', 'choosing']);

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const oneOf = (v: unknown, allowed: Set<string>) => typeof v === 'string' && allowed.has(v);

function isShape(v: unknown): v is Shape {
  return isRecord(v) && oneOf(v.zone, ZONES) && typeof v.d === 'string' && v.d.length <= 1200 && PATH.test(v.d)
    && (v.fill === undefined || oneOf(v.fill, INKS)) && (v.stroke === undefined || oneOf(v.stroke, INKS));
}

/** Server output is validated there too; the browser re-checks before anything reaches the page. */
export function isTemplateSpec(v: unknown): v is TemplateSpec {
  if (!isRecord(v) || !isRecord(v.palette) || !isRecord(v.typography)) return false;
  const {palette, typography} = v;
  return (v.version === undefined || v.version === 1) && typeof v.name === 'string' && v.name.length > 0 && v.name.length <= 32
    && oneOf(v.layout, LAYOUTS) && oneOf(v.ornament, ORNAMENTS) && oneOf(v.header, HEADERS) && oneOf(v.table, TABLES)
    && oneOf(v.totals, TOTALS) && oneOf(v.footer, FOOTERS) && oneOf(v.closing, CLOSINGS)
    && oneOf(typography.display, DISPLAYS) && oneOf(typography.labels, LABELS) && oneOf(typography.tracking, TRACKING)
    && ['ink', 'paper', 'primary', 'secondary', 'metal', 'metal_light'].every(k => typeof palette[k] === 'string' && HEX.test(palette[k] as string))
    && (v.backdrop === undefined || v.backdrop === null || oneOf(v.backdrop, BACKDROPS))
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

/** Up to three distinctive colours from a prepared logo, for the design brief. Runs locally.
 * Decodes the bytes with createImageBitmap: an <img> with a data: URL is blocked by the production CSP. */
export async function logoColours(logo: Blob | null): Promise<string[]> {
  if (!logo) return [];
  const bitmap = await createImageBitmap(logo);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 48;
  const context = canvas.getContext('2d', {willReadFrequently: true});
  if (!context) { bitmap.close(); return []; }
  context.drawImage(bitmap, 0, 0, 48, 48);
  bitmap.close();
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
  const found = [...buckets.values()].sort((x, y) => y.count - x.count);
  const total = found.reduce((sum, bucket) => sum + bucket.count, 0);
  const own: Colour[] = [];
  for (const {count, r, g, b} of found) {
    const colour: Colour = [r / count, g / count, b / count];
    if (count < total * SMALL_SHARE || own.length === 3) break;
    if (!own.some((from, i) => own.some((to, j) => i <= j && distanceToBlend(colour, from, to) < BLEND_DISTANCE))) own.push(colour);
  }
  const hex = (n: number) => Math.round(n).toString(16).padStart(2, '0').toUpperCase();
  return own.map(([r, g, b]) => `#${hex(r)}${hex(g)}${hex(b)}`);
}

type Colour = [number, number, number];
const SMALL_SHARE = 0.03, BLEND_DISTANCE = 36;
/** How far a colour is from the mixes of two others. Smoothed edges make such mixes, and they are not brand colours. */
function distanceToBlend(c: Colour, from: Colour, to: Colour): number {
  const along: Colour = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
  const length = along[0] ** 2 + along[1] ** 2 + along[2] ** 2;
  const t = length ? Math.max(0, Math.min(1, ((c[0] - from[0]) * along[0] + (c[1] - from[1]) * along[1] + (c[2] - from[2]) * along[2]) / length)) : 0;
  return Math.hypot(c[0] - from[0] - t * along[0], c[1] - from[1] - t * along[1], c[2] - from[2] - t * along[2]);
}
