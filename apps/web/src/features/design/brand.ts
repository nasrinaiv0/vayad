import {contrast, luminance, type Palette, type TemplateSpec} from './spec';

const DARK = 0.18, DEEP = 0.1, READABLE_DARKENED = 0.45, VIVID = 0.35, APART = 2.2;
const channels = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));

export function mix(from: string, toward: string, amount: number): string {
  const end = channels(toward);
  return '#' + channels(from).map((v, i) => Math.round(v + ((end[i] ?? v) - v) * amount).toString(16).padStart(2, '0')).join('').toUpperCase();
}
function vividness(hex: string): number {
  const values = channels(hex), max = Math.max(...values);
  return max < 64 ? 0 : (max - Math.min(...values)) / max;
}

/**
 * The design in the logo's own colours: a dark one fills the bands and the most vivid other one
 * draws the lines. A colour that would leave text unreadable is not used. The service does the same
 * for the designs it suggests (`brand` in designs.py), checked against shared cases.
 */
export function brandDesign(spec: TemplateSpec, colours: readonly string[]): TemplateSpec {
  const own = colours.map(c => c.toUpperCase());
  const vivid = own.filter(c => vividness(c) >= VIVID).sort((a, b) => vividness(b) - vividness(a));
  const dark = own.filter(c => luminance(c) <= DARK);
  const lead = vivid[0];
  // The first dark colour that isn't a grey, so a red and black logo gives a red design.
  let primary = dark.find(c => vivid.includes(c)) ?? dark.sort((a, b) => luminance(a) - luminance(b))[0] ?? null;
  if (!primary && lead && luminance(lead) <= READABLE_DARKENED) {
    primary = lead;
    while (luminance(primary) > DEEP) primary = mix(primary, '#000000', 0.08);
  }
  const band = primary ?? spec.palette.primary;
  const accent = vivid.find(c => contrast(c, band) >= APART);
  if (!primary && !accent) return spec;
  return {...spec, palette: {...spec.palette,
    ...(primary ? {primary, secondary: mix(primary, '#FFFFFF', 0.16)} : {}),
    ...(accent ? {metal: accent, metal_light: mix(accent, '#FFFFFF', 0.5)} : {})}};
}

/** Headings in the band colour when that reads on the paper, otherwise in the text colour. */
export const headingInk = (palette: Palette) => contrast(palette.primary, palette.paper) >= 4.5 ? palette.primary : palette.ink;

/** Rules in the design's metal. A metal as pale as the paper would disappear, so the band colour draws them. */
export const ruleInk = (palette: Palette) => contrast(palette.metal, palette.paper) >= 1.5 ? palette.metal : headingInk(palette);

/** How clearly a picture or the logo's outline shows behind the text. Same values as `backdrop_strength` in designs.py. */
export const backdropStrength = ({backdrop}: Pick<TemplateSpec, 'backdrop'>) => backdrop === 'none' ? 0 : backdrop === 'soft' ? 0.5 : 1;

const READABLE = 4.5, STEPS = 25;
/** How well the better of the two text colours reads on a band. */
const onBand = (band: string, palette: Palette) => Math.max(contrast(band, palette.paper), contrast(band, palette.ink));
const lighter = (band: string) => mix(band, '#FFFFFF', 0.16);
/** The colour itself when words read on it, otherwise the nearest step toward `end` where they do. */
function until(colour: string, end: string, reads: (colour: string) => boolean): string {
  for (let step = 0; step < STEPS; step++) {
    const next = mix(colour, end, step / STEPS);
    if (reads(next)) return next;
  }
  return end;
}

/**
 * Two colours picked by hand. Words are printed on both, in the paper or the text colour, whichever reads
 * better. A colour in between, where neither reads well, moves away from the middle until one does.
 */
export function handPalette(palette: Palette, main: string, accent: string): {palette: Palette; adjusted: boolean} {
  const primary = until(main, '#000000', c => Math.min(onBand(c, palette), onBand(lighter(c), palette)) >= READABLE);
  const metal = until(accent, '#FFFFFF', c => onBand(c, palette) >= READABLE);
  return {palette: {...palette, primary, secondary: lighter(primary), metal, metal_light: mix(metal, '#FFFFFF', 0.5)},
    adjusted: primary !== main.toUpperCase() || metal !== accent.toUpperCase()};
}
