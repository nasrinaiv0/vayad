import {existsSync} from 'node:fs';
import type {Artwork} from './headers.ts';
import {FOLDS, INK, MIST, paper, SNOW, SUN} from './paper.ts';
import {picture, ROOT} from './render.ts';

/**
 * Real app screens on flat colour, with one invoice that folds itself up from the first picture to the last.
 * `low` puts the caption under the screen, for screens whose story is at the bottom.
 */
interface Panel { screen: string; caption: [string, string]; note?: string; look: keyof typeof LOOKS; low?: boolean }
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

function panel(series: Series, {screen, caption, note, look, low = false}: Panel, at: number): string {
  const {ink, edge} = LOOKS[look], {text, width, height} = series, frame = series.screen;
  const top = low ? text.low : text.y, place = low ? `bottom:${height - frame.low}px` : `top:${frame.y}px`;
  return `<h1 style="position:absolute;left:${text.x}px;top:${top}px;font-size:${text.size}px;line-height:1.02;font-weight:900;letter-spacing:-.04em;color:${ink}">${caption.join('<br>')}</h1>
    ${note ? `<p style="position:absolute;left:${text.x + text.size * 0.04}px;top:${top + text.size * 2.22}px;font-size:${text.size * 0.33}px;font-weight:700;color:${ink};opacity:.72">${note}</p>` : ''}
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

const PREMIUM = 'With Vayad Premium';
/** Vayad gets each reminder ready and the person sends it, so the caption never says that Vayad does. */
const REMINDERS: Panel = {screen: 'automation', caption: ['Reminders,', 'ready to send.'], note: PREMIUM, look: 'sun'};
const APPLE: Panel[] = [
  {screen: 'chat', caption: ['Type one line.', 'Get an invoice.'], note: PREMIUM, look: 'sun', low: true},
  {screen: 'invoice', caption: ['Check the total.', 'Save the PDF.'], look: 'mist'},
  {screen: 'home', caption: ['See who', 'owes you.'], note: PREMIUM, look: 'ink'},
  REMINDERS,
  {screen: 'client', caption: ['Every client', 'on one page.'], note: PREMIUM, look: 'mist'},
  {screen: 'notices', caption: ['Know what’s', 'due today.'], note: PREMIUM, look: 'ink'},
  // The New invoice widget works on every plan.
  {screen: 'widget-settings', caption: ['Add a widget.', 'Or ask Siri.'], note: 'Owed to you: with Vayad Premium', look: 'sun'},
  {screen: 'home-dark', caption: ['Easy on', 'the eyes.'], note: PREMIUM, look: 'ink'},
];
const PLAY: Panel[] = [
  {screen: 'chat', caption: ['Type one line.', 'Get an invoice.'], note: PREMIUM, look: 'sun'},
  {screen: 'invoice', caption: ['Every total,', 'worked out.'], look: 'mist'},
  {screen: 'preview', caption: ['Dressed for', 'the client.'], note: PREMIUM, look: 'ink'},
  REMINDERS,
  {screen: 'client', caption: ['Every client', 'on one page.'], note: PREMIUM, look: 'mist'},
  {screen: 'designs', caption: ['Nine designs', 'to pick from.'], note: PREMIUM, look: 'sun'},
  {screen: 'client-dark', caption: ['Easy on', 'the eyes.'], note: PREMIUM, look: 'ink'},
];

interface Spot { y: number; size: number; /** How far left of the seam, so the paper stays off the next caption. */ back: number }

/** The folds, one at each seam. `gap` is one picture's width. The first can fly elsewhere. */
function story(gap: number, spot: Spot, first: Spot = spot): string {
  const steps = [FOLDS.flat, FOLDS.lifting, FOLDS.house, FOLDS.narrowing, FOLDS.dart, FOLDS.rising, FOLDS.plane];
  return steps.map((fold, at) => {
    const {y, size, back} = at ? spot : first;
    return paper(gap * (at + 1) - back, y - at * size * 0.06, fold, {turn: 18 + at * 5, lean: 34 + at * 3, roll: -10 - at, size}, 'close');
  }).join('');
}

const iphone: Series = {
  folder: 'app-store/iphone', captures: 'iPhone/', panels: APPLE, width: 1320, height: 2870,
  sizes: [{name: '6.9-inch/', width: 1320, height: 2868}, {name: '6.3-inch/', width: 1206, height: 2622}],
  text: {x: 100, y: 150, low: 2390, size: 138}, screen: {x: 155, y: 590, low: 2290, width: 1010, radius: 128}, papers: story(1320, {y: 385, size: 250, back: 88}, {y: 1010, size: 430, back: 185}),
};
const ipad: Series = {
  folder: 'app-store/ipad', captures: 'iPad/', panels: APPLE, width: 2064, height: 2752,
  sizes: [{name: '', width: 2064, height: 2752}],
  text: {x: 242, y: 130, low: 2230, size: 150}, screen: {x: 242, y: 600, low: 2130, width: 1580, radius: 42}, papers: story(2064, {y: 390, size: 380, back: 70}, {y: 1080, size: 620, back: 260}),
};
const phone: Series = {
  folder: 'google-play/phone', captures: 'android/phone-', panels: PLAY, width: 1440, height: 2560,
  sizes: [{name: '', width: 1440, height: 2560}],
  text: {x: 110, y: 120, low: 2090, size: 140}, screen: {x: 272, y: 540, low: 2000, width: 896, radius: 72}, papers: story(1440, {y: 330, size: 320, back: 130}),
};
const tablet: Series = {
  folder: 'google-play/tablet', captures: 'android/tablet-', panels: PLAY, width: 2560, height: 1440,
  sizes: [{name: '', width: 2560, height: 1440}],
  text: {x: 110, y: 420, low: 420, size: 116}, screen: {x: 900, y: 233, low: 1208, width: 1560, radius: 40}, papers: story(2560, {y: 1170, size: 340, back: 40}),
};

export const screens: Artwork[] = [iphone, ipad, phone, tablet].flatMap(artworks);
