import {mkdirSync} from 'node:fs';
import {dirname} from 'node:path';
import {feature, header, search, type Artwork} from './headers.ts';
import {draw, open, ROOT} from './render.ts';
import {screens} from './screens.ts';

/** `node store/art/build.ts [part of a file name]` draws the store pictures into store/. */
const every: Artwork[] = [header, search, feature, ...screens];
const wanted = every.filter(art => art.file.includes(process.argv[2] ?? ''));
const browser = await open();
try {
  // Four at a time: each page holds several large pictures.
  const waiting = [...wanted];
  await Promise.all([1, 2, 3, 4].map(async () => {
    for (let art = waiting.shift(); art; art = waiting.shift()) {
      const file = `${ROOT}store/${art.file}`;
      mkdirSync(dirname(file), {recursive: true});
      await draw(browser, file, art.width, art.height, art.background, art.body);
    }
  }));
} finally {
  await browser.close();
}
console.log(wanted.map(art => art.file).join('\n'));
