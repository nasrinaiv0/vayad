import {expect, test, type Page} from '@playwright/test';
import {SCENES, type SceneId} from '../src/features/film/scenes';

test.use({storageState: {cookies: [], origins: []}});
const PUBLIC = 'http://127.0.0.1:4174/';

/** Silence as a WAV file. The length says whose words these are: no two scenes have the same. */
function silence(seconds: number): Buffer {
  const rate = 8000, samples = Math.round(seconds * rate), file = Buffer.alloc(44 + samples * 2);
  file.write('RIFF', 0); file.writeUInt32LE(36 + samples * 2, 4); file.write('WAVEfmt ', 8); file.writeUInt32LE(16, 16);
  file.writeUInt16LE(1, 20); file.writeUInt16LE(1, 22); file.writeUInt32LE(rate, 24); file.writeUInt32LE(rate * 2, 28);
  file.writeUInt16LE(2, 32); file.writeUInt16LE(16, 34); file.write('data', 36); file.writeUInt32LE(samples * 2, 40);
  return file;
}
type Lengths = Partial<Record<SceneId, number>>;
const LENGTHS = {open: 2, write: 2.5, style: 3, plan: 3.5, share: 4} satisfies Record<SceneId, number>;

interface Heard {what: 'start' | 'stop'; clip: number; place: number; after: number; at: number}
/** Serves the narrator's files and writes down when a voice starts and stops. `null` is a file that can't be had. */
async function studio(page: Page, lengths: Lengths | null = LENGTHS) {
  const asked: string[] = [];
  await page.route('**/film/*.m4a', route => {
    const scene = SCENES.find(one => route.request().url().endsWith(`/${one.id}.m4a`))?.id;
    const seconds = scene && lengths?.[scene];
    asked.push(scene ?? route.request().url());
    return seconds ? route.fulfill({body: silence(seconds), contentType: 'audio/wav'}) : route.fulfill({status: 404, body: ''});
  });
  await page.addInitScript(() => {
    const heard: unknown[] = [];
    Object.assign(window, {heard});
    const {start, stop} = AudioBufferSourceNode.prototype;
    const note = (node: AudioBufferSourceNode, what: string, place: number, after: number) =>
      heard.push({what, clip: Math.round((node.buffer?.duration ?? 0) * 100) / 100, place, after, at: performance.now()});
    AudioBufferSourceNode.prototype.start = function (when = 0, place = 0) { note(this, 'start', place, 0); start.call(this, when, place); };
    AudioBufferSourceNode.prototype.stop = function (when = 0) { note(this, 'stop', 0, when - this.context.currentTime); stop.call(this, when); };
  });
  const heard = () => page.evaluate(() => (window as unknown as {heard: Heard[]}).heard);
  return {asked, heard, voices: async () => (await heard()).filter(one => one.what === 'start').map(one => one.clip)};
}
const button = (page: Page, name: string) => page.getByRole('button', {name, exact: true});
const title = (page: Page, at: 0 | 1 | 2 | 3 | 4) => page.getByRole('heading', {name: SCENES[at].title});

test('the narrator is silent and downloads nothing until someone turns the sound on, then reads every scene', async ({page}) => {
  const {asked, heard, voices} = await studio(page);
  await page.goto(PUBLIC);
  await button(page, 'Next').click();
  await expect(title(page, 1)).toBeVisible();
  expect(asked).toEqual([]);
  expect(await voices()).toEqual([]);

  await button(page, 'Turn sound on').click();
  await expect(button(page, 'Turn sound off')).toBeVisible();
  await expect.poll(voices).toEqual([LENGTHS.write]);
  expect((await heard())[0]).toMatchObject({place: 0});
  await button(page, 'Next').click();
  await expect.poll(voices).toEqual([LENGTHS.write, LENGTHS.style]);
  // The first voice fades quickly instead of being cut, and never talks over the next.
  const [stopped] = (await heard()).filter(one => one.what === 'stop');
  expect(stopped).toMatchObject({clip: LENGTHS.write});
  expect(stopped!.after).toBeCloseTo(.12, 2);

  await button(page, 'Turn sound off').click();
  await expect(button(page, 'Turn sound on')).toBeVisible();
  expect((await heard()).at(-1)).toMatchObject({what: 'stop', clip: LENGTHS.style});
  await button(page, 'Next').click();
  await expect(title(page, 3)).toBeVisible();
  expect(await voices()).toEqual([LENGTHS.write, LENGTHS.style]);
});

test('a scene waits for its sentence, and a short sentence never shortens a scene', async ({page}) => {
  const {heard, voices} = await studio(page, {open: 6, write: 1});
  await page.goto(PUBLIC);
  await button(page, 'Turn sound on').click();
  await expect.poll(voices, {timeout: 15_000}).toEqual([6, 1]);
  await expect(title(page, 2)).toBeVisible({timeout: 15_000});
  const [open, write] = (await heard()).filter(one => one.what === 'start');
  const waited = (write!.at - open!.at) / 1000;
  expect(waited).toBeGreaterThan(6.2);
  expect(waited).toBeLessThan(7.5);
  expect(await page.evaluate(() => performance.now()) - write!.at).toBeGreaterThan((SCENES[1].seconds - .3) * 1000);
});

test('Pause stops the voice, Play carries on with the sentence, and Back starts the scene before', async ({page}) => {
  const {heard, voices} = await studio(page, {open: 5, write: 6});
  await page.goto(PUBLIC);
  await button(page, 'Next').click();
  await button(page, 'Turn sound on').click();
  await expect.poll(voices).toEqual([6]);
  await page.waitForTimeout(700);
  await button(page, 'Pause').click();
  expect((await heard()).at(-1)).toMatchObject({what: 'stop', clip: 6});
  await page.waitForTimeout(600);
  expect(await voices()).toEqual([6]);
  await button(page, 'Play').click();
  await expect.poll(voices).toEqual([6, 6]);
  const [first, stopped, second] = await heard();
  const read = (stopped!.at - first!.at) / 1000;
  expect(Math.abs(second!.place - read)).toBeLessThan(.25);
  await page.keyboard.press('ArrowLeft');
  await expect.poll(voices).toEqual([6, 6, 5]);
  expect((await heard()).at(-1)).toMatchObject({place: 0});
  await button(page, 'Skip').click();
  expect((await heard()).at(-1)).toMatchObject({what: 'stop', clip: 5});
});

test('leaving the tab stops the voice until the person is back', async ({page}) => {
  const {heard, voices} = await studio(page, {open: 6});
  await page.goto(PUBLIC);
  await button(page, 'Turn sound on').click();
  await expect.poll(voices).toEqual([6]);
  const away = (hidden: boolean) => page.evaluate(now => {
    Object.defineProperty(document, 'hidden', {configurable: true, get: () => now});
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
  await away(true);
  await expect.poll(async () => (await heard()).at(-1)?.what).toBe('stop');
  await page.waitForTimeout(400);
  expect(await voices()).toEqual([6]);
  await away(false);
  await expect.poll(voices).toEqual([6, 6]);
});

test('turning the sound on also plays a paused film', async ({page}) => {
  const {voices} = await studio(page);
  await page.goto(PUBLIC);
  await button(page, 'Pause').click();
  await button(page, 'Next').click();
  await button(page, 'Turn sound on').click();
  await expect(button(page, 'Pause')).toBeVisible();
  await expect.poll(voices).toEqual([LENGTHS.write]);
});

test('the choice is remembered, but a film that opens by itself stays silent', async ({page}) => {
  const {asked, voices} = await studio(page);
  await page.goto('/#settings/motion');
  await button(page, 'Watch the introduction').click();
  await button(page, 'Turn sound on').click();
  await expect.poll(voices).toEqual([LENGTHS.open]);
  await button(page, 'Skip').click();
  await expect(page.getByRole('region', {name: 'Introduction to Vayad'})).toHaveCount(0);
  await button(page, 'Watch the introduction').click();
  await expect(button(page, 'Turn sound off')).toBeVisible();
  await expect.poll(voices).toEqual([LENGTHS.open, LENGTHS.open]);

  // Nobody has touched this page yet. The test tool itself counts as a tap, so the page is told the truth here.
  await page.addInitScript(() => {
    localStorage.setItem('vayad.film.sound', '1');
    Object.defineProperty(navigator, 'userActivation', {get: () => ({hasBeenActive: false, isActive: false})});
  });
  asked.length = 0;
  await page.goto(PUBLIC);
  await expect(title(page, 0)).toBeVisible();
  await page.waitForTimeout(700);
  await expect(button(page, 'Turn sound on')).toBeVisible();
  expect(asked).toEqual([]);
  expect(await voices()).toEqual([]);
});

test('with reduced motion the narrator reads the still scene and nothing moves on by itself', async ({page}) => {
  await page.emulateMedia({reducedMotion: 'reduce'});
  const {voices} = await studio(page, {open: .4, write: .5});
  await page.goto(PUBLIC);
  // By keyboard as well: moving to the button must not count as pausing here, because there is no Play to undo it.
  await page.keyboard.press('Tab');
  await button(page, 'Turn sound on').press('Enter');
  await expect.poll(voices).toEqual([.4]);
  await page.waitForTimeout(1500);
  await expect(title(page, 0)).toBeVisible();
  await button(page, 'Next').click();
  await expect.poll(voices).toEqual([.4, .5]);
});

test('without its files the film goes on silently', async ({page}) => {
  const {asked, voices} = await studio(page, null);
  await page.goto(PUBLIC);
  await button(page, 'Turn sound on').click();
  await expect.poll(() => asked.length).toBeGreaterThan(0);
  await expect(title(page, 1)).toBeVisible({timeout: 10_000});
  expect(await voices()).toEqual([]);
});

test('the files on the site can be played under the site\'s security policy', async ({page}) => {
  const refused: string[] = [];
  page.on('console', message => { if (/Content Security Policy/i.test(message.text())) refused.push(message.text()); });
  await page.addInitScript(() => {
    const heard: number[] = [];
    Object.assign(window, {heard});
    const {start} = AudioBufferSourceNode.prototype;
    AudioBufferSourceNode.prototype.start = function (when = 0, place = 0) { heard.push(this.buffer?.duration ?? 0); start.call(this, when, place); };
  });
  await page.goto(PUBLIC);
  await button(page, 'Turn sound on').click();
  const voices = () => page.evaluate(() => (window as unknown as {heard: number[]}).heard);
  for (const at of SCENES.keys()) {
    await expect.poll(async () => (await voices()).length, {message: SCENES[at]!.id}).toBe(at + 1);
    expect((await voices())[at]).toBeGreaterThan(1);
    if (at < SCENES.length - 1) await button(page, 'Next').click();
  }
  expect(refused).toEqual([]);
});
