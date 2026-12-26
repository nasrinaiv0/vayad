import {expect, test, type Page} from '@playwright/test';
import {endOf, LENGTH, SCENES} from '../src/features/film/scenes';

test.use({storageState: {cookies: [], origins: []}});
const PUBLIC = 'http://127.0.0.1:4174/';

/** Silence as a WAV file. */
function silence(seconds: number): Buffer {
  const rate = 8000, samples = Math.round(seconds * rate), file = Buffer.alloc(44 + samples * 2);
  file.write('RIFF', 0); file.writeUInt32LE(36 + samples * 2, 4); file.write('WAVEfmt ', 8); file.writeUInt32LE(16, 16);
  file.writeUInt16LE(1, 20); file.writeUInt16LE(1, 22); file.writeUInt32LE(rate, 24); file.writeUInt32LE(rate * 2, 28);
  file.writeUInt16LE(2, 32); file.writeUInt16LE(16, 34); file.write('data', 36); file.writeUInt32LE(samples * 2, 40);
  return file;
}
/** The length says which of the two files is heard. */
const MUSIC = 46, VOICE = 45;

interface Heard {what: 'start' | 'stop'; file: number; place: number; after: number; film: number}
/** Serves the film's two sound files and writes down what is heard, and where the picture is at that moment. */
async function studio(page: Page, answer: {missing?: boolean; wait?: number} = {}) {
  const asked: string[] = [];
  await page.route('**/film/*.m4a', async route => {
    const name = new URL(route.request().url()).pathname;
    asked.push(name);
    if (answer.wait) await new Promise(done => setTimeout(done, answer.wait));
    if (answer.missing) await route.fulfill({status: 404, body: ''});
    else await route.fulfill({body: silence(name.endsWith('voice.m4a') ? VOICE : MUSIC), contentType: 'audio/wav'});
  });
  await page.addInitScript(() => {
    const heard: unknown[] = [];
    Object.assign(window, {heard});
    const {start, stop} = AudioBufferSourceNode.prototype;
    const note = (node: AudioBufferSourceNode, what: string, place: number, after: number) => heard.push({what, file: Math.round(node.buffer?.duration ?? 0), place, after,
      film: Number(document.querySelector('.film-world')?.getAnimations()[0]?.currentTime ?? -1) / 1000});
    AudioBufferSourceNode.prototype.start = function (when = 0, place = 0) { note(this, 'start', place, 0); start.call(this, when, place); };
    AudioBufferSourceNode.prototype.stop = function (when = 0) { note(this, 'stop', 0, when - this.context.currentTime); stop.call(this, when); };
  });
  const heard = () => page.evaluate(() => (window as unknown as {heard: Heard[]}).heard);
  const starts = async () => (await heard()).filter(({what}) => what === 'start');
  /** Waits until the sound has started this many times, and returns the last start. */
  const started = async (times: number) => {
    await expect.poll(async () => (await starts()).length).toBe(times * 2);
    const [one, other] = (await starts()).slice(-2) as [Heard, Heard];
    // The music and the voice are one recording in two files, so they always start at the same place.
    expect(new Set([one.file, other.file])).toEqual(new Set([MUSIC, VOICE]));
    expect(one.place).toBe(other.place);
    return one;
  };
  return {asked, heard, starts, started};
}
const film = (page: Page) => page.getByRole('region', {name: 'Introduction to Vayad'});
const button = (page: Page, name: string) => page.getByRole('button', {name, exact: true});
const mode = (page: Page, wanted: string) => expect(film(page)).toHaveAttribute('data-mode', wanted);
const clock = (page: Page) => film(page).evaluate(el => Number(el.querySelector('.film-world')?.getAnimations()[0]?.currentTime) / 1000);

test('the film starts with its music and its narrator when somebody asks for them', async ({page}) => {
  const {started} = await studio(page);
  await page.goto(PUBLIC);
  await button(page, 'Play with sound').click();
  await mode(page, 'playing');
  const first = await started(1);
  expect(first.place).toBeGreaterThanOrEqual(0);
  expect(Math.abs(first.place - first.film)).toBeLessThan(.12);
  await expect(button(page, 'Turn sound off')).toBeVisible();
});

test('without sound nothing is heard, and turning it on in the middle joins the picture', async ({page}) => {
  const {started, starts, heard} = await studio(page);
  await page.goto(PUBLIC);
  await button(page, 'Without sound').click();
  await expect.poll(() => clock(page)).toBeGreaterThan(1);
  expect(await starts()).toEqual([]);
  await button(page, 'Turn sound on').click();
  const joined = await started(1);
  expect(joined.place).toBeGreaterThan(1);
  expect(Math.abs(joined.place - joined.film)).toBeLessThan(.12);

  await button(page, 'Turn sound off').click();
  await expect(button(page, 'Turn sound on')).toBeVisible();
  // It fades within a moment instead of being cut.
  const stops = (await heard()).filter(({what}) => what === 'stop');
  expect(stops).toHaveLength(2);
  for (const {after} of stops) expect(after).toBeCloseTo(.14, 1);
  await page.waitForTimeout(400);
  expect(await starts()).toHaveLength(2);
});

test('the sound follows Pause, Play and a jump to another scene', async ({page}) => {
  const {started, starts, heard} = await studio(page);
  await page.goto(PUBLIC);
  await button(page, 'Play with sound').click();
  await started(1);
  await expect.poll(() => clock(page)).toBeGreaterThan(.8);
  await button(page, 'Pause').click();
  await expect.poll(async () => (await heard()).at(-1)?.what).toBe('stop');
  const held = await clock(page);
  await page.waitForTimeout(500);
  expect(await starts()).toHaveLength(2);
  await button(page, 'Play').click();
  expect(Math.abs((await started(2)).place - held)).toBeLessThan(.2);

  await button(page, 'Next').click();
  const jumped = await started(3);
  expect(jumped.place).toBeGreaterThanOrEqual(SCENES[1].start);
  expect(jumped.place).toBeLessThan(SCENES[1].start + .5);
  await button(page, 'Skip').click();
  expect((await heard()).filter(({what}) => what === 'stop')).toHaveLength(6);
});

test('leaving the tab holds the picture and the sound together until the person is back', async ({page}) => {
  const {started, starts, heard} = await studio(page);
  await page.goto(PUBLIC);
  await button(page, 'Play with sound').click();
  await started(1);
  const away = (hidden: boolean) => page.evaluate(now => {
    Object.defineProperty(document, 'hidden', {configurable: true, get: () => now});
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
  await away(true);
  await expect.poll(async () => (await heard()).at(-1)?.what).toBe('stop');
  const held = await clock(page);
  await page.waitForTimeout(500);
  expect(await clock(page)).toBe(held);
  expect(await starts()).toHaveLength(2);
  await away(false);
  expect(Math.abs((await started(2)).place - held)).toBeLessThan(.2);
});

test('a still picture reads its own scene and then stops, also by keyboard and with reduced motion', async ({page}) => {
  await page.emulateMedia({reducedMotion: 'reduce'});
  const {started, heard} = await studio(page);
  await page.goto(PUBLIC);
  // Moving to the button must not count as pausing here, because there is no Play to undo it.
  await page.keyboard.press('Tab');
  await button(page, 'Turn sound on').press('Enter');
  const first = await started(1);
  expect(first.place).toBeGreaterThanOrEqual(0);
  expect(first.place).toBeLessThan(.3);
  await button(page, 'Next').click();
  const second = await started(2);
  expect(second.place).toBeGreaterThanOrEqual(SCENES[1].start);
  expect(second.place).toBeLessThan(SCENES[1].start + .3);
  // Its end is set the moment it starts: where the next scene begins.
  const ends = (await heard()).filter(({what, after}) => what === 'stop' && after > 1).slice(-2);
  expect(ends).toHaveLength(2);
  for (const {after} of ends) expect(Math.abs(after - (endOf(SCENES[1]) - SCENES[1].start))).toBeLessThan(.6);
  await page.waitForTimeout(700);
  await expect(film(page).getByRole('heading', {name: SCENES[1].title})).toBeVisible();
});

test('a slow connection never holds the film up, and the sound joins when it is there', async ({page}) => {
  const {started} = await studio(page, {wait: 4000});
  await page.goto(PUBLIC);
  // The app is drawn a moment after the page has loaded, because it knows its language first.
  await expect(button(page, 'Play with sound')).toBeVisible();
  const asked = Date.now();
  await button(page, 'Play with sound').click();
  await mode(page, 'playing');
  expect(Date.now() - asked).toBeLessThan(3500);
  const joined = await started(1);
  expect(joined.place).toBeGreaterThan(.5);
  expect(Math.abs(joined.place - joined.film)).toBeLessThan(.12);
});

test('without its files the film goes on silently', async ({page}) => {
  const {asked, starts} = await studio(page, {missing: true});
  await page.goto(PUBLIC);
  await button(page, 'Play with sound').click();
  await mode(page, 'playing');
  await expect.poll(() => clock(page)).toBeGreaterThan(1);
  expect(asked.length).toBeGreaterThan(0);
  expect(await starts()).toEqual([]);
});

test('nobody downloads the sound before asking for it', async ({page}) => {
  const {asked, started} = await studio(page);
  await page.goto(PUBLIC);
  await expect(button(page, 'Play with sound')).toBeVisible();
  await page.waitForTimeout(500);
  expect(asked).toEqual([]);
  await button(page, 'Play with sound').click();
  await started(1);
  expect(asked.sort()).toEqual(['/film/score.m4a', '/film/voice.m4a']);
});

test('a film that starts without sound downloads none', async ({page}) => {
  const {asked} = await studio(page);
  await page.goto(PUBLIC);
  await button(page, 'Without sound').click();
  await mode(page, 'playing');
  await expect.poll(() => clock(page)).toBeGreaterThan(1);
  expect(asked).toEqual([]);
});

test('the files on the site can be played under the site\'s security policy, and are as long as the film', async ({page}) => {
  const refused: string[] = [];
  page.on('console', message => { if (/Content Security Policy/i.test(message.text())) refused.push(message.text()); });
  await page.addInitScript(() => {
    const heard: number[] = [];
    Object.assign(window, {heard});
    const {start} = AudioBufferSourceNode.prototype;
    AudioBufferSourceNode.prototype.start = function (when = 0, place = 0) { heard.push(this.buffer?.duration ?? 0); start.call(this, when, place); };
  });
  await page.goto(PUBLIC);
  await button(page, 'Play with sound').click();
  await expect.poll(() => page.evaluate(() => (window as unknown as {heard: number[]}).heard.length)).toBe(2);
  for (const seconds of await page.evaluate(() => (window as unknown as {heard: number[]}).heard)) {
    expect(seconds).toBeGreaterThanOrEqual(LENGTH);
    expect(seconds).toBeLessThan(LENGTH + 1);
  }
  expect(refused).toEqual([]);
});
