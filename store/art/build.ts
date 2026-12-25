import {mkdirSync} from 'node:fs';
import {dirname} from 'node:path';
import {feature, header, search, type Artwork} from './headers.ts';
import {draw, open, ROOT} from './render.ts';

/** `node store/art/build.ts [part of a file name]` draws the store pictures into store/. */
const every: Artwork[] = [header, search, feature];
const wanted = every.filter(art => art.file.includes(process.argv[2] ?? ''));
const browser = await open();
try {
  await Promise.all(wanted.map(async art => {
    const file = `${ROOT}store/${art.file}`;
    mkdirSync(dirname(file), {recursive: true});
    await draw(browser, file, art.width, art.height, art.background, art.body);
  }));
} finally {
  await browser.close();
}
console.log(wanted.map(art => art.file).join('\n'));
