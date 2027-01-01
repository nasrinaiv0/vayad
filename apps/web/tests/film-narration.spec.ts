import {expect, test, type Page} from '@playwright/test';
import {LENGTH, SCENES} from '../src/features/film/scenes';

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
async function studio(page: Page, answer: {missing?: boolean; hold?: boolean | 'voice' | 'score'} = {}) {
  const asked: string[] = [];
  let release!: () => void;
  const delivery = new Promise<void>(done => { release = done; });
  await page.route('**/film/*.m4a', async route => {
    const name = new URL(route.request().url()).pathname;
    asked.push(name);
    if (answer.hold === true || (answer.hold && name.endsWith('/' + answer.hold + '.m4a'))) await delivery;
    if (answer.missing) await route.fulfill({status: 404, body: ''});
    else await route.fulfill({body: silence(name.endsWith('voice.m4a') ? VOICE : MUSIC), contentType: 'audio/wav'});
  });
  await page.addInitScript(() => {
    const heard: unknown[] = [];
    Object.assign(window, {heard});
    for (const name of ['pointerdown', 'keydown', 'click']) {
      window.addEventListener(name, event => {
        if (event.isTrusted) Reflect.set(window, 'usedInput', true);
      }, {capture: true});
    }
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
  return {asked, heard, starts, started, release};
}
const film = (page: Page) => page.getByRole('region', {name: 'Introduction to Vayad'});
// Keep dev-server startup separate from the timing checks that start with the first frame.
async function openFilm(page: Page) {
  await page.goto(PUBLIC);
  await expect(film(page)).toBeVisible({timeout: 15_000});
}

const mode = (page: Page, wanted: string) => expect(film(page)).toHaveAttribute('data-mode', wanted);
const clock = (page: Page) => film(page).evaluate(el => Number(el.querySelector('.film-world')?.getAnimations()[0]?.currentTime) / 1000);

test('autoplay starts the music and narration in sync without asking for a tap', async ({page}) => {
  const {started} = await studio(page);
  await openFilm(page);
  await expect(film(page).locator('button')).toHaveCount(0);
  await mode(page, 'playing');
  const first = await started(1);
  expect(first.place).toBeGreaterThanOrEqual(0);
  expect(Math.abs(first.place - first.film), JSON.stringify(first)).toBeLessThan(.12);
  expect(await page.evaluate(() => Reflect.get(window, 'usedInput'))).toBeUndefined();
});

/** A busy output can fall behind the display even with the audio context running. */
async function slowOutput(page: Page, rate: number) {
  await page.addInitScript(speed => {
    const origin = performance.now();
    Object.defineProperty(AudioContext.prototype, 'currentTime', {
      get: () => (performance.now() - origin) * speed / 1000,
    });
    Object.defineProperty(AudioContext.prototype, 'outputLatency', {get: () => 0});
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (when = 0, offset = 0) {
      const clock = () => offset + this.context.currentTime - when;
      if (!Reflect.has(window, 'audibleTime')) Reflect.set(window, 'audibleTime', clock);
      start.call(this, when, offset);
    };
  }, rate);
}

test('a slow audio output keeps narration and a late track with the picture without restarting', async ({page}) => {
  await slowOutput(page, .85);
  const {starts, release} = await studio(page, {hold: 'score'});
  await openFilm(page);
  await expect.poll(async () => (await starts()).length).toBe(1);
  await expect.poll(() => clock(page), {timeout: 8000}).toBeGreaterThan(3.2);
  release();
  await expect.poll(async () => (await starts()).length).toBe(2);
  const [, second] = await starts();
  const difference = await film(page).evaluate(el => {
    const picture = Number(el.querySelector('.film-world')!.getAnimations()[0]!.currentTime) / 1000;
    return picture - Reflect.get(window, 'audibleTime')();
  });
  expect(Math.abs(difference)).toBeLessThan(.2);
  expect(Math.abs(second!.place - second!.film)).toBeLessThan(.2);
  await page.keyboard.press('m');
  await expect.poll(() => film(page).evaluate(el => el.querySelector('.film-world')!.getAnimations()[0]!.playbackRate)).toBe(1);
  expect(await starts()).toHaveLength(2);
});

test('adjusting the picture for a slow speaker never brings a finished caption back', async ({page}) => {
  await slowOutput(page, .79);
  const {started} = await studio(page);
  await openFilm(page);
  await started(1);
  for (const scene of SCENES.slice(1, 4)) {
    await page.keyboard.press('ArrowRight');
    await expect(film(page)).toHaveAttribute('data-scene', scene.id);
    await expect(film(page)).toHaveAttribute('data-mode', 'playing');
  }

  // None of the first three scenes should reappear as the picture changes speed.
  const prior = SCENES.slice(0, 3).flatMap(scene => scene.said).length;
  const stale = await film(page).evaluate(async (el, count) => {
    const oldWords = [...el.querySelectorAll('.film-spoken p')].slice(0, count)
      .map(line => line.querySelector('span > span')!);
    const seen = new Set<string>();
    const stop = performance.now() + 1900;
    do {
      for (const word of oldWords) {
        if (word.checkVisibility({opacityProperty: true, visibilityProperty: true})) seen.add(word.textContent!);
      }
      await new Promise(resolve => setTimeout(resolve, 40));
    } while (performance.now() < stop);
    return [...seen];
  }, prior);
  expect(stale).toEqual([]);
});

test('reduced motion does not leave a scene before a slow narrator finishes', async ({page}) => {
  await slowOutput(page, .82);
  await page.emulateMedia({reducedMotion: 'reduce'});
  const {started} = await studio(page);
  await openFilm(page);
  await started(1);
  await expect(film(page)).toHaveAttribute('data-scene', 'write', {timeout: 12_000});
  expect(await page.evaluate(() => Reflect.get(window, 'audibleTime')())).toBeGreaterThan(SCENES[1].start - .2);
  expect(await clock(page)).toBeCloseTo(SCENES[1].still);
});

test('a stalled audio clock cannot trap the viewer on a still', async ({page}) => {
  await slowOutput(page, 0);
  await page.emulateMedia({reducedMotion: 'reduce'});
  const {started} = await studio(page);
  await openFilm(page);
  await started(1);
  await expect(film(page)).toHaveAttribute('data-scene', 'write', {timeout: 11_000});
});

test('mute and unmute stay synchronized with the picture', async ({page}) => {
  const {started, starts, heard} = await studio(page);
  await openFilm(page);
  await started(1);
  await page.keyboard.press('m');
  await expect.poll(() => clock(page)).toBeGreaterThan(1);
  expect(await starts()).toHaveLength(2);
  await page.keyboard.press('m');
  const joined = await started(2);
  expect(joined.place).toBeGreaterThan(1);
  expect(Math.abs(joined.place - joined.film)).toBeLessThan(.12);

  await page.keyboard.press('m');
  await expect.poll(async () => (await heard()).at(-1)?.what).toBe('stop');
  // It fades within a moment instead of being cut.
  const stops = (await heard()).filter(({what}) => what === 'stop');
  expect(stops).toHaveLength(4);
  for (const {after} of stops) expect(after).toBeCloseTo(.14, 1);
  await page.waitForTimeout(400);
  expect(await starts()).toHaveLength(4);
});

test('the sound follows Pause, Play and a jump to another scene', async ({page}) => {
  const {started, starts, heard} = await studio(page);
  await openFilm(page);
  await started(1);
  await expect.poll(() => clock(page)).toBeGreaterThan(.8);
  await page.keyboard.press('Space');
  await expect.poll(async () => (await heard()).at(-1)?.what).toBe('stop');
  const held = await clock(page);
  await page.waitForTimeout(500);
  expect(await starts()).toHaveLength(2);
  await page.keyboard.press('Space');
  expect(Math.abs((await started(2)).place - held)).toBeLessThan(.2);

  await page.keyboard.press('ArrowRight');
  const jumped = await started(3);
  expect(jumped.place).toBeGreaterThanOrEqual(SCENES[1].start);
  expect(jumped.place).toBeLessThan(SCENES[1].start + .5);
  await page.keyboard.press('Escape');
  await expect(film(page)).toHaveCount(0);
  expect((await heard()).filter(({what}) => what === 'stop')).toHaveLength(6);
});

test('leaving the tab holds the picture and the sound together until the person is back', async ({page}) => {
  const {started, starts, heard} = await studio(page);
  await openFilm(page);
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

test('reduced motion narrates automatically across stills and joins the right place on a jump', async ({page}) => {
  await page.emulateMedia({reducedMotion: 'reduce'});
  const {started, starts} = await studio(page);
  await openFilm(page);
  const first = await started(1);
  expect(first.place).toBeLessThan(SCENES[0].still);
  expect(await clock(page)).toBeCloseTo(SCENES[0].still, 2);
  await expect(film(page)).toHaveAttribute('data-scene', 'write', {timeout: 14_000});
  expect(await clock(page)).toBeCloseTo(SCENES[1].still, 2);
  expect(await starts()).toHaveLength(2);
  await page.keyboard.press('ArrowRight');
  const second = await started(2);
  expect(second.place).toBeGreaterThanOrEqual(SCENES[2].start);
  expect(second.place).toBeLessThan(SCENES[2].start + .5);
  await expect(film(page).getByRole('heading', {name: SCENES[2].title})).toBeVisible();
});

test('reduced motion advances in time with narration when the browser stops repainting', async ({page}) => {
  await page.emulateMedia({reducedMotion: 'reduce'});
  // Firefox can stop advancing the document timeline while all the pictures are still.
  await page.addInitScript(() => { Object.defineProperty(document.timeline, 'currentTime', {value: 184}); });
  const {started, starts} = await studio(page);
  await openFilm(page);
  await started(1);
  await expect(film(page)).toHaveAttribute('data-scene', 'write', {timeout: 12_000});
  expect(await clock(page)).toBeCloseTo(SCENES[1].still);
  expect(await starts()).toHaveLength(2);
});

test('a slow connection never holds the film up, and the sound joins when it is there', async ({page}) => {
  const {starts, release} = await studio(page, {hold: true});
  await openFilm(page);
  await mode(page, 'playing');
  // Release the files only after the picture has moved. This also catches a player
  // that reports 'playing' while waiting indefinitely for the network.
  await expect.poll(() => clock(page), {timeout: 3500}).toBeGreaterThan(.5);
  expect(await starts()).toEqual([]);
  release();
  // The two files can finish decoding on different frames. Each must be in sync
  // with its own frame when it joins a film that is already playing.
  await expect.poll(async () => (await starts()).length).toBe(2);
  const joined = await starts();
  expect(new Set(joined.map(one => one.file))).toEqual(new Set([MUSIC, VOICE]));
  for (const one of joined) {
    expect(one.place).toBeGreaterThan(.5);
    expect(Math.abs(one.place - one.film)).toBeLessThan(.12);
  }
});

test('a cold audio decoder gets time to play the first sentence from the beginning', async ({page}) => {
  const {started} = await studio(page);
  await page.addInitScript(() => {
    const decode = AudioContext.prototype.decodeAudioData;
    AudioContext.prototype.decodeAudioData = async function (buffer) {
      const track = await decode.call(this, buffer);
      await new Promise(done => setTimeout(done, 1850));
      return track;
    };
  });
  await openFilm(page);
  const first = await started(1);
  expect(first.place).toBeLessThan(.25);
  expect(Math.abs(first.place - first.film)).toBeLessThan(.12);
});

for (const late of ['score', 'voice'] as const) {
  test('a stalled ' + late + ' track does not silence the other one or restart it on arrival', async ({page}) => {
    const {starts, release} = await studio(page, {hold: late});
    await openFilm(page);
    try {
      await expect.poll(() => clock(page)).toBeGreaterThan(.6);
      await expect.poll(async () => (await starts()).map(entry => entry.file)).toEqual([late === 'score' ? VOICE : MUSIC]);
      expect((await starts())[0]!.place).toBeLessThan(.25);
    } finally {
      release();
    }
    await expect.poll(async () => (await starts()).length).toBe(2);
    const joined = (await starts())[1]!;
    expect(joined.file).toBe(late === 'score' ? MUSIC : VOICE);
    expect(joined.place).toBeGreaterThan(.5);
    expect(Math.abs(joined.place - joined.film)).toBeLessThan(.12);
  });
}

test('without its files the film goes on silently', async ({page}) => {
  const {asked, starts} = await studio(page, {missing: true});
  await openFilm(page);
  await mode(page, 'playing');
  await expect.poll(() => clock(page)).toBeGreaterThan(1);
  expect(asked.length).toBeGreaterThan(0);
  expect(await starts()).toEqual([]);
});

test('a first playback downloads the two tracks exactly once', async ({page}) => {
  const {asked, started} = await studio(page);
  await openFilm(page);
  await started(1);
  expect(asked.sort()).toEqual(['/film/score.m4a', '/film/voice.m4a']);
});

test('no audio or visual introduction is loaded for a returning visitor', async ({page}) => {
  const {asked} = await studio(page);
  await page.addInitScript(() => localStorage.setItem('vayad.film.seen', '1'));
  await page.goto(PUBLIC);
  await expect(page.getByRole('button', {name: 'Sign in', exact: true})).toBeVisible();
  await expect(film(page)).toHaveCount(0);
  expect(asked).toEqual([]);
});

for (const denied of ['reject', 'pending'] as const) {
  test('autoplay permission ' + denied + ' still allows sound on the first tap without pausing or jumping', async ({page}) => {
    const {started, starts} = await studio(page);
    // Some engines reject resume(), others leave it pending until a trusted tap.
    await page.addInitScript(denial => {
      let gesture = false, allowed = false;
      window.addEventListener('pointerup', event => { gesture = event.isTrusted; }, {capture: true});
      const resume = AudioContext.prototype.resume;
      Object.defineProperty(AudioContext.prototype, 'state', {get() { return allowed ? 'running' : 'suspended'; }});
      AudioContext.prototype.resume = function () {
        if (!gesture) return denial === 'reject' ? Promise.reject(new DOMException('Gesture required')) : new Promise<void>(() => {});
        allowed = true;
        this.dispatchEvent(new Event('statechange'));
        return resume.call(this);
      };
    }, denied);
    await openFilm(page);
    await expect(film(page)).toContainText('for sound');
    await expect.poll(() => clock(page)).toBeGreaterThan(1);
    expect(await starts()).toEqual([]);
    await page.mouse.click(220, 230);
    const first = await started(1);
    expect(first.place).toBeGreaterThan(1);
    expect(Math.abs(first.place - first.film)).toBeLessThan(.12);
    await mode(page, 'playing');
    await expect(film(page)).toHaveAttribute('data-scene', 'open');
    await expect(film(page)).not.toContainText('for sound');
  });
}

test('a tap to allow sound while the tracks load does not pause the opening', async ({page}) => {
  const {starts, release} = await studio(page, {hold: true});
  await page.addInitScript(() => {
    let allowed = false, gesture = false;
    window.addEventListener('pointerup', event => { gesture = event.isTrusted; }, {capture: true});
    Object.defineProperty(AudioContext.prototype, 'state', {get: () => allowed ? 'running' : 'suspended'});
    AudioContext.prototype.resume = async function () {
      if (!gesture) throw new DOMException('Gesture required');
      allowed = true;
      this.dispatchEvent(new Event('statechange'));
    };
  });
  await openFilm(page);
  // Check the first prompt while the playhead is still at the opening.
  const hint = film(page).locator('.film-hint');
  try {
    await expect(hint).toContainText('for sound', {timeout: 900});
    await page.mouse.click(220, 230);
    await mode(page, 'playing');
  } finally {
    release();
  }
  await expect.poll(async () => (await starts()).length).toBe(2);
  await expect(hint).toContainText('to pause');
});

test('a browser that stays silent still allows pause, resume and exit', async ({page}) => {
  const {starts} = await studio(page);
  await page.addInitScript(() => {
    Object.defineProperty(AudioContext.prototype, 'state', {get: () => 'suspended'});
    AudioContext.prototype.resume = async () => { throw new DOMException('Unavailable'); };
  });
  await openFilm(page);
  await expect(film(page)).toContainText('for sound');
  await page.mouse.click(120, 240);
  await expect(film(page)).toContainText('to pause');
  await page.mouse.click(120, 240);
  await mode(page, 'held');
  await page.mouse.click(120, 240);
  await mode(page, 'playing');
  await page.keyboard.press('Escape');
  await expect(film(page)).toHaveCount(0);
  expect(await starts()).toEqual([]);
});

test('leaving before the files finish prevents any late playback', async ({page}) => {
  const {starts, asked, release} = await studio(page, {hold: true});
  await openFilm(page);
  await expect.poll(() => asked.length).toBe(2);
  await page.keyboard.press('Escape');
  await expect(film(page)).toHaveCount(0);
  release();
  await expect.poll(() => page.evaluate(() => performance.getEntriesByType('resource')
    .filter(entry => entry.name.endsWith('.m4a')).length)).toBe(2);
  await page.waitForTimeout(2000);
  expect(await starts()).toEqual([]);
});

test('the files on the site can be played under the site\'s security policy, and are as long as the film', {tag: '@packaged'}, async ({page}) => {
  const refused: string[] = [];
  page.on('console', message => { if (/Content Security Policy/i.test(message.text())) refused.push(message.text()); });
  await page.addInitScript(() => {
    const heard: number[] = [];
    Object.assign(window, {heard});
    const {start} = AudioBufferSourceNode.prototype;
    AudioBufferSourceNode.prototype.start = function (when = 0, place = 0) { heard.push(this.buffer?.duration ?? 0); start.call(this, when, place); };
  });
  await openFilm(page);
  await expect.poll(() => page.evaluate(() => (window as unknown as {heard: number[]}).heard.length)).toBe(2);
  for (const seconds of await page.evaluate(() => (window as unknown as {heard: number[]}).heard)) {
    expect(seconds).toBeGreaterThanOrEqual(LENGTH);
    expect(seconds).toBeLessThan(LENGTH + 1);
  }
  expect(refused).toEqual([]);
});
