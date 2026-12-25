import {FOLDS, INK, paper, SUN, SUN_SHADE} from './paper.ts';
import {picture} from './render.ts';

export interface Artwork {
  file: string; width: number; height: number; background: string; body: string;
  /** Stores crop the outside on some screens. Everything that matters stays in here. */
  safe?: {x: number; y: number; width: number; height: number};
}

const FOX = picture('public/fox/welcome.webp');
/** Vayad's own fox. Its paw is at 78% across and 44% down. */
const fox = (x: number, y: number, size: number) => `
  <ellipse cx="${x + size * 0.45}" cy="${y + size * 0.965}" rx="${size * 0.31}" ry="${size * 0.05}" fill="${SUN_SHADE}"/>
  <image href="${FOX}" x="${x}" y="${y}" width="${size}" height="${size}"/>`;

const art = (width: number, height: number, inside: string, more = '') =>
  `<svg class="art" viewBox="0 0 ${width} ${height}">${inside}</svg>${more}`;

const ground = (y: number) => ({y, fill: SUN_SHADE});

/** App Store product page header: an invoice folds itself into Vayad's plane on its way to the fox. */
export const header: Artwork = {
  file: 'app-store/header.png', width: 3840, height: 1646, background: SUN,
  safe: {x: 1097, y: 493, width: 1646, height: 661},
  body: art(3840, 1646, [
    paper(200, 620, FOLDS.flat, {turn: 16, lean: 34, roll: -10, size: 700}, ground(1200)),
    paper(840, 850, FOLDS.house, {turn: 27, lean: 42, roll: -12, size: 580}, ground(1260)),
    fox(1150, 505, 640),
    paper(2210, 700, FOLDS.plane, {turn: 42, lean: 46, roll: -14, size: 660}, ground(1130)),
    paper(3460, 420, FOLDS.plane, {turn: 50, lean: 44, roll: -18, size: 1000}, ground(1290)),
  ].join('')),
};

/** App Store search results picture. */
export const search: Artwork = {
  file: 'app-store/search.png', width: 3840, height: 2560, background: SUN,
  safe: {x: 836, y: 765, width: 2168, height: 1030},
  body: art(3840, 2560, [
    paper(330, 1190, FOLDS.flat, {turn: 16, lean: 34, roll: -10, size: 1000}, ground(2010)),
    fox(790, 835, 940),
    paper(2300, 1140, FOLDS.plane, {turn: 42, lean: 46, roll: -14, size: 920}, ground(1760)),
    paper(3620, 500, FOLDS.plane, {turn: 50, lean: 44, roll: -18, size: 1040}, ground(1500)),
  ].join('')),
};

/** Google Play feature graphic. */
export const feature: Artwork = {
  file: 'google-play/feature.png', width: 1024, height: 500, background: SUN,
  body: art(1024, 500, [
    fox(430, 128, 330),
    paper(858, 158, FOLDS.plane, {turn: 42, lean: 46, roll: -14, size: 236}, ground(420)),
  ].join(''), `<h1 style="position:absolute;left:64px;top:132px;font-size:74px;line-height:1.02;font-weight:900;letter-spacing:-.04em;color:${INK}">Invoicing,<br>minus<br>the fuss.</h1>`),
};
