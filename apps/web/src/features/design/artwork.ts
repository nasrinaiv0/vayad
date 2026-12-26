import art from '../../../../../contracts/templates/premium-art.json';
import type {TemplateSpec} from './spec';

/** One path of the premium artwork. The server PDF draws the same file (design_pdf.py). */
export interface Layer { d: string; fill?: string; stroke?: string; width?: number; opacity?: number; clip?: boolean }

export const PAGE = {width: art.width, header: art.header, footer: art.footer, height: art.height} as const;
export const REVERSED = art.reversed;
export const FRAME = art.frame;

const TOP: Record<TemplateSpec['ornament'], Record<TemplateSpec['header'], readonly Layer[]>> = art.top;
const BOTTOM: Record<TemplateSpec['footer'], readonly Layer[]> = art.bottom;
const BOTTOM_ORNAMENT: Record<TemplateSpec['ornament'], Record<TemplateSpec['footer'], readonly Layer[]>> = art.bottomOrnament;
const FIELDS: Record<TemplateSpec['header'], string> = art.fields;

/** The coloured field behind the title. Empty for designs without one. */
export const fieldPath = (spec: TemplateSpec) => FIELDS[spec.header];
export const topLayers = (spec: TemplateSpec) => TOP[spec.ornament][spec.header];
export const bottomLayers = (spec: TemplateSpec) => [...BOTTOM[spec.footer], ...BOTTOM_ORNAMENT[spec.ornament][spec.footer]];
