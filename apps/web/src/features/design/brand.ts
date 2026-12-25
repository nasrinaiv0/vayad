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
