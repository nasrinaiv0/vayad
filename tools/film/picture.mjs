// Draws the introduction's picture for the iPhone app, which plays it behind its own captions:
//   npm run dev -- --port 4180        (the website without demo data)
//   PW_CHROMIUM_PATH=… node tools/film/picture.mjs http://localhost:4180/ SOUND.wav OUT.mp4 [workers]
// When only the sound changes, put it beside the finished picture with ffmpeg's `-c:v copy` instead.
// Every frame is the website's own stage, held at one moment, so both apps show the same film. The picture is wider and
// higher than the stage, because what flies past leaves it: 72 by 84 of the stage's units, with the stage in the middle.
import {fork, spawnSync} from 'node:child_process';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from '@playwright/test';
import {LENGTH} from '../../apps/web/src/features/film/scenes.ts';

const FPS = 60, UNIT = 30, WIDE = 72, HIGH = 84, FRAMES = Math.round(LENGTH * FPS);
const name = at => `${String(at).padStart(5, '0')}.jpg`;
/** Only the stage, at a size where one unit is `UNIT` pixels, and without the lights that go down when the film opens. */
const STAGE = `
  .film { display: block !important; padding: 0 !important; background: #000 !important; } .film::before, .film-house { content: none !important; animation: none !important; }
  .film :is(.film-top, .film-copy, .film-hint) { visibility: hidden !important; position: absolute !important; }
  .film-view { position: absolute !important; inset: 0 !important; margin: 0 !important; } .film-set { font-size: ${UNIT}px !important; }`;

async function draw(site, folder, from, to) {
  const browser = await chromium.launch({executablePath: process.env.PW_CHROMIUM_PATH || undefined});
  const page = await browser.newPage({viewport: {width: WIDE * UNIT, height: HIGH * UNIT}, deviceScaleFactor: 1});
  await page.goto(site);
  await page.locator('.film').waitFor();
  // Freeze the master clock as well as the stage so the film cannot end between frames.
  await page.keyboard.press('Space');
  await page.locator('.film[data-mode="held"]').waitFor();
  await page.addStyleTag({content: STAGE});
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].map(image => image.decode().catch(() => undefined)));
    window.motions = document.querySelector('.film-set').getAnimations({subtree: true});
    for (const motion of window.motions) motion.playbackRate = 0;
  });
  const camera = await page.context().newCDPSession(page);
  for (let at = from; at < to; at++) {
    await page.evaluate(time => {
      for (const motion of window.motions) motion.currentTime = time;
      return new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
    }, at * 1000 / FPS);
    const {data} = await camera.send('Page.captureScreenshot', {format: 'jpeg', quality: 96});
    writeFileSync(join(folder, name(at)), Buffer.from(data, 'base64'));
  }
  await browser.close();
}

if (process.send) {
  const [site, folder, from, to] = process.argv.slice(2);
  await draw(site, folder, Number(from), Number(to));
  process.exit(0);
}
const [site, sound, out, workers = '3'] = process.argv.slice(2);
if (!site || !sound || !out) throw new Error('Give the site, the sound and the file to write.');
const folder = process.env.FILM_FRAMES || mkdtempSync(join(tmpdir(), 'vayad-film-')), parts = Number(workers);
await Promise.all(Array.from({length: parts}, (_, part) => new Promise((done, fail) => {
  const child = fork(fileURLToPath(import.meta.url), [site, folder, Math.floor(FRAMES * part / parts), Math.floor(FRAMES * (part + 1) / parts)].map(String));
  child.on('exit', code => code === 0 ? done() : fail(new Error(`Part ${part + 1} stopped.`)));
})));
// A frame that is complete every half second lets the app jump. The colours are marked as what they are, so black stays black.
const {status} = spawnSync('ffmpeg', ['-v', 'error', '-y', '-framerate', String(FPS), '-i', join(folder, '%05d.jpg'), '-i', sound,
  '-vf', 'scale=in_range=pc:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709:flags=accurate_rnd+full_chroma_int+full_chroma_inp,format=yuv420p', '-c:v', 'libx265', '-preset', 'medium', '-crf', '23', '-tag:v', 'hvc1',
  '-x265-params', 'log-level=error:keyint=30:min-keyint=30:colorprim=bt709:transfer=iec61966-2-1:colormatrix=bt709:range=limited',
  '-color_primaries', 'bt709', '-color_trc', 'iec61966-2-1', '-colorspace', 'bt709', '-color_range', 'tv',
  '-c:a', 'aac', '-b:a', '128k', '-t', String(LENGTH), '-map_metadata', '-1', '-movflags', '+faststart', out], {stdio: 'inherit'});
if (!process.env.FILM_FRAMES) rmSync(folder, {recursive: true});
process.exit(status ?? 1);
