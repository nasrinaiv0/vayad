import {existsSync} from 'node:fs';
import type {Artwork} from './headers.ts';
import {FOLDS, INK, MIST, paper, SNOW, SUN} from './paper.ts';
import {picture, ROOT} from './render.ts';

/**
 * Real app screens on flat colour, with one invoice that folds itself up from the first picture to the last.
 * `low` puts the caption under the screen, for screens whose story is at the bottom.
 */
interface Panel { screen: string; caption: [string, string]; look: keyof typeof LOOKS; low?: boolean }
interface Series {
  folder: string; captures: string; panels: Panel[];
  /** The size everything is laid out at, and the exact sizes the store takes. */
  width: number; height: number; sizes: {name: string; width: number; height: number}[];
  text: {x: number; y: number; low: number; size: number}; screen: {x: number; y: number; low: number; width: number; radius: number};
  papers: string;
}

const LOOKS = {
  sun: {background: SUN, ink: INK, edge: 'rgb(0 0 0 / .14)'},
  mist: {background: MIST, ink: INK, edge: 'rgb(0 0 0 / .12)'},
  ink: {background: INK, ink: SNOW, edge: 'rgb(255 255 255 / .22)'},
} as const;

function panel(series: Series, {screen, caption, look, low = false}: Panel, at: number): string {
  const {ink, edge} = LOOKS[look], {text, width, height} = series, frame = series.screen;
  const top = low ? text.low : text.y, place = low ? `bottom:${height - frame.low}px` : `top:${frame.y}px`;
  return `<h1 style="position:absolute;left:${text.x}px;top:${top}px;font-size:${text.size}px;line-height:1.02;font-weight:900;letter-spacing:-.04em;color:${ink}">${caption.join('<br>')}</h1>
    <img src="${picture(`store/build/${series.captures}${screen}.png`)}" style="position:absolute;left:${frame.x}px;${place};width:${frame.width}px;border-radius:${frame.radius}px;box-shadow:0 0 0 ${width / 660}px ${edge}">
    <svg class="art" viewBox="${at * width} 0 ${width} ${height}">${series.papers}</svg>`;
}

function artworks(series: Series): Artwork[] {
  if (!series.panels.every(({screen}) => existsSync(`${ROOT}store/build/${series.captures}${screen}.png`))) return [];
  return series.sizes.flatMap(size => series.panels.map((each, at): Artwork => ({
    file: `${series.folder}/${size.name}${at + 1}-${each.screen}.png`, width: size.width, height: size.height, background: LOOKS[each.look].background,
    body: `<div style="position:absolute;inset:0 auto auto 0;width:${series.width}px;height:${series.height}px;transform-origin:0 0;transform:scale(${size.width / series.width})">${panel(series, each, at)}</div>`,
  })));
}

/** Every panel is a page that every account has. Plans that can't be bought in the app yet stay out of the listing. */
const APPLE: Panel[] = [
  {screen: 'invoice', caption: ['Make an invoice', 'in minutes.'], look: 'sun'},
  {screen: 'preview', caption: ['Check the total.', 'Save the PDF.'], look: 'mist'},
  {screen: 'line', caption: ['Quantity, price,', 'discount, tax.'], look: 'ink'},
  {screen: 'dates', caption: ['Your terms.', 'Your due date.'], look: 'sun'},
  {screen: 'import', caption: ['Bring items in', 'from a sheet.'], look: 'mist'},
  {screen: 'number', caption: ['Your own', 'numbering.'], look: 'ink'},
  {screen: 'sender', caption: ['Your name', 'on the invoice.'], look: 'sun'},
  {screen: 'invoice-dark', caption: ['Easy on', 'the eyes.'], look: 'ink'},
];
const PLAY: Panel[] = [...APPLE.slice(0, 5), {screen: 'number', caption: ['Your own', 'numbering.'], look: 'sun'}, ...APPLE.slice(7)];

interface Spot { y: number; size: number; /** How far left of the seam, so the paper stays off the next caption. */ back: number }

/** The folds, one at each seam, clear of every screen. `gap` is one picture's width. */
function story(gap: number, spot: Spot): string {
  const steps = [FOLDS.flat, FOLDS.lifting, FOLDS.house, FOLDS.narrowing, FOLDS.dart, FOLDS.rising, FOLDS.plane];
  return steps.map((fold, at) => {
    const {y, size, back} = spot;
    return paper(gap * (at + 1) - back, y - at * size * 0.06, fold, {turn: 18 + at * 5, lean: 34 + at * 3, roll: -10 - at, size}, 'close');
  }).join('');
}

const iphone: Series = {
  folder: 'app-store/iphone', captures: 'iPhone/', panels: APPLE, width: 1320, height: 2870,
  sizes: [{name: '6.9-inch/', width: 1320, height: 2868}, {name: '6.3-inch/', width: 1206, height: 2622}],
  text: {x: 100, y: 150, low: 2390, size: 138}, screen: {x: 155, y: 590, low: 2290, width: 1010, radius: 128}, papers: story(1320, {y: 385, size: 250, back: 88}),
};
const ipad: Series = {
  folder: 'app-store/ipad', captures: 'iPad/', panels: APPLE, width: 2064, height: 2752,
  sizes: [{name: '', width: 2064, height: 2752}],
  text: {x: 242, y: 130, low: 2230, size: 150}, screen: {x: 242, y: 600, low: 2130, width: 1580, radius: 42}, papers: story(2064, {y: 390, size: 380, back: 70}),
};
const phone: Series = {
  folder: 'google-play/phone', captures: 'android/phone-', panels: PLAY, width: 1440, height: 2560,
  sizes: [{name: '', width: 1440, height: 2560}],
  text: {x: 110, y: 120, low: 2090, size: 140}, screen: {x: 272, y: 540, low: 2000, width: 896, radius: 72}, papers: story(1440, {y: 330, size: 320, back: 130}),
};
const tablet: Series = {
  folder: 'google-play/tablet', captures: 'android/tablet-', panels: PLAY, width: 2560, height: 1440,
  sizes: [{name: '', width: 2560, height: 1440}],
  text: {x: 110, y: 380, low: 380, size: 108}, screen: {x: 1010, y: 190, low: 1096, width: 1450, radius: 40}, papers: story(2560, {y: 1290, size: 250, back: 40}),
};

export const screens: Artwork[] = [iphone, ipad, phone, tablet].flatMap(artworks);
