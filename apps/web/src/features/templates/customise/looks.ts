import type {TemplateSpec} from '../../design/spec';

export interface Option<T> { value: T; label: string }

/** A small set of pairs that print well: a dark colour for the bands and one for the lines. */
export const COLOURS: readonly {name: string; main: string; accent: string}[] = [
  {name: 'Navy and gold', main: '#0F1F3D', accent: '#B8893B'},
  {name: 'Forest and brass', main: '#0F3D2E', accent: '#B48A3C'},
  {name: 'Black and gold', main: '#121212', accent: '#C9A14A'},
  {name: 'Burgundy and gold', main: '#5A1222', accent: '#C2A06A'},
  {name: 'Plum and rose', main: '#3E2650', accent: '#D9A5B3'},
  {name: 'Blue and silver', main: '#0B2A4A', accent: '#8A99AB'},
  {name: 'Teal and amber', main: '#0E4A52', accent: '#E0A33E'},
  {name: 'Clay and sand', main: '#6E331A', accent: '#D7AE84'},
];

export const TYPEFACES: readonly Option<TemplateSpec['typography']['display']>[] = [
  {value: 'cinzel', label: 'Cinzel'}, {value: 'playfair', label: 'Playfair'}, {value: 'nunito', label: 'Nunito'}];
export const CLOSINGS: readonly Option<TemplateSpec['closing']>[] = [
  {value: 'business', label: 'Thank you for your business'}, {value: 'trust', label: 'Thank you for your trust'},
  {value: 'partnership', label: 'Thank you for your partnership'}, {value: 'choosing', label: 'Thank you for choosing us'}];
export const ORNAMENTS: readonly Option<TemplateSpec['ornament']>[] = [
  {value: 'none', label: 'Plain'}, {value: 'ribbon', label: 'Ribbon'}, {value: 'deco', label: 'Art deco'},
  {value: 'botanical', label: 'Leaves'}, {value: 'geometric', label: 'Geometric'}, {value: 'wave', label: 'Waves'}];
export const CORNERS: readonly Option<TemplateSpec['header']>[] = [
  {value: 'full', label: 'Straight'}, {value: 'angled', label: 'Angled'}, {value: 'arched', label: 'Curved'}, {value: 'none', label: 'Open'}];
export type Strength = 'none' | 'soft' | 'full';
export const STRENGTHS: readonly Option<Strength>[] = [{value: 'none', label: 'Off'}, {value: 'soft', label: 'Soft'}, {value: 'full', label: 'Full'}];

/** A changed design gets a name of its own, so it is never mistaken for the one it started from. */
export const ownName = (name: string) => name.startsWith('My ') ? name : `My ${name}`.slice(0, 32).trim();

/** "Full" is how every design prints without this setting, so it is left out again. */
export function withStrength({backdrop: _, ...design}: TemplateSpec, strength: Strength): TemplateSpec {
  return strength === 'full' ? design : {...design, backdrop: strength};
}
